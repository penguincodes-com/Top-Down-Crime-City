import type { EventBus } from "../core/EventBus.ts";
import type { InputSnapshot } from "../core/InputManager.ts";
import type { PedestrianState } from "../entities/PedestrianState.ts";
import type { RoadblockState } from "../entities/PoliceState.ts";
import type { PlayerState, VehicleKind } from "../entities/types.ts";
import type { VehicleState } from "../entities/VehicleState.ts";
import { clamp, distance, TILE_SIZE } from "../utils/math.ts";
import type { WorldGrid } from "../world/WorldGrid.ts";
import { moveWithTileCollision, overlapsSolidTile } from "./CollisionSystem.ts";
import type { PedestrianSystem } from "./PedestrianSystem.ts";
import { getVehicleSpec, type TrafficSystem } from "./TrafficSystem.ts";

export interface VehicleConfig {
  enterRadiusTiles: number;
  safeExitSpeedKmh: number;
  unsafeExitDamage: number;
  pedKnockdownRecoverySec: number;
}

export interface StoredGarageVehicle {
  kind: VehicleKind;
  hp: number;
}

export function pxPerSecToKmh(speedPx: number): number {
  return Math.abs(speedPx) * 0.22;
}

export class GarageStorage {
  readonly maxSlots = 3;
  private slots: StoredGarageVehicle[] = [];

  getStored(): readonly StoredGarageVehicle[] {
    return this.slots;
  }

  setStored(list: StoredGarageVehicle[]): void {
    this.slots = list.slice(0, this.maxSlots).map((v) => ({ ...v }));
  }

  storeVehicle(kind: VehicleKind, hp: number): boolean {
    if (this.slots.length >= this.maxSlots) return false;
    this.slots.push({ kind, hp });
    return true;
  }

  retrieveVehicle(index: number): StoredGarageVehicle | null {
    if (index < 0 || index >= this.slots.length) return null;
    const [removed] = this.slots.splice(index, 1);
    return removed ?? null;
  }
}

export function tryEnterOrExitVehicle(
  player: PlayerState,
  traffic: TrafficSystem,
  peds: PedestrianSystem,
  grid: WorldGrid,
  bus: EventBus,
  cfg: VehicleConfig,
): boolean {
  if (player.vehicleId !== null) {
    const veh = findVehicleById(traffic.pool.active, player.vehicleId);
    if (!veh) {
      player.vehicleId = null;
      return false;
    }

    const exitPos = findSafeExitPosition(veh, player, grid);
    veh.driverId = null;
    player.vehicleId = null;
    player.x = exitPos.x;
    player.y = exitPos.y;
    player.vx = 0;
    player.vy = 0;

    const speedKmh = pxPerSecToKmh(veh.speed);
    if (speedKmh > cfg.safeExitSpeedKmh) {
      player.hp = Math.max(0, player.hp - cfg.unsafeExitDamage);
      player.timeSinceDamage = 0;
      player.knockedDownTimer = 0.6;
      bus.emit("player:damaged", {
        amount: cfg.unsafeExitDamage,
        hp: player.hp,
        source: "vehicle_bailout",
      });
    }

    bus.emit("player:exitedVehicle", { vehicleId: veh.id, speedKmh });
    return true;
  }

  // Enter nearest driveable vehicle within 1.5 tiles
  const maxDist = cfg.enterRadiusTiles * TILE_SIZE;
  let bestVeh: VehicleState | null = null;
  let bestDist = Infinity;

  for (const veh of traffic.pool.active) {
    if (veh.kind === "helicopter" || veh.isPolice) continue;
    const edgeDist =
      distance(player.x, player.y, veh.x, veh.y) -
      Math.max(veh.width, veh.height) * 0.35;
    if (edgeDist <= maxDist && edgeDist < bestDist) {
      bestDist = edgeDist;
      bestVeh = veh;
    }
  }

  if (!bestVeh) return false;

  const wasCivilianOwned = bestVeh.isNpcTraffic || bestVeh.isParked;
  bestVeh.isParked = false;
  bestVeh.isNpcTraffic = false;
  bestVeh.driverId = player.id;
  player.vehicleId = bestVeh.id;
  player.x = bestVeh.x;
  player.y = bestVeh.y;
  player.vx = 0;
  player.vy = 0;

  if (wasCivilianOwned && !bestVeh.stolenWitnessed) {
    bestVeh.stolenWitnessed = true;
    triggerCarTheftReaction(bestVeh.x, bestVeh.y, peds.pool.active);
    bus.emit("crime:committed", {
      type: "car_theft",
      x: bestVeh.x,
      y: bestVeh.y,
      perpetratorIsPlayer: true,
    });
  }

  bus.emit("player:enteredVehicle", { vehicleId: bestVeh.id });
  return true;
}

export function updatePlayerVehicle(
  player: PlayerState,
  traffic: TrafficSystem,
  peds: PedestrianSystem,
  grid: WorldGrid,
  bus: EventBus,
  input: InputSnapshot,
  cfg: VehicleConfig,
  dt: number,
  weatherSpeedMultiplier = 1,
  roadblocks: readonly RoadblockState[] = [],
): VehicleState | null {
  if (player.vehicleId === null) return null;
  const v = findVehicleById(traffic.pool.active, player.vehicleId);
  if (!v) {
    player.vehicleId = null;
    return null;
  }

  if (v.tireBlownTimer > 0) {
    v.tireBlownTimer = Math.max(0, v.tireBlownTimer - dt);
  }
  const tireMultiplier = v.tireBlownTimer > 0 ? 0.48 : 1;
  const spec = getVehicleSpec(v.kind);
  const topSpeed = spec.topSpeedPx * weatherSpeedMultiplier * tireMultiplier;

  if (v.hp <= 0) {
    // Disabled engine coasts to stop and emits smoke
    v.speed = approachZero(v.speed, spec.brakePx * 0.5 * dt);
    v.vx = approachZero(v.vx, spec.brakePx * 0.5 * dt);
    v.vy = approachZero(v.vy, spec.brakePx * 0.5 * dt);
    v.smokeTimer += dt;
  } else {
    const throttle = -input.moveY; // W/Up = +1, S/Down = -1
    const steer = input.moveX;
    const handbrake = input.attackHeld;

    if (handbrake) {
      v.speed = approachZero(v.speed, spec.brakePx * 1.15 * dt);
    } else if (throttle > 0.05) {
      if (v.speed < 0) {
        v.speed = Math.min(0, v.speed + spec.brakePx * dt);
      } else {
        v.speed = Math.min(topSpeed, v.speed + spec.accelPx * throttle * dt);
      }
    } else if (throttle < -0.05) {
      if (v.speed > 0) {
        v.speed = Math.max(0, v.speed - spec.brakePx * dt);
      } else {
        v.speed = Math.max(
          -spec.reverseSpeedPx,
          v.speed + spec.accelPx * throttle * dt,
        );
      }
    } else {
      // Natural rolling drag
      v.speed = approachZero(v.speed, spec.accelPx * 0.42 * dt);
    }

    if (Math.abs(v.speed) > 4 && Math.abs(steer) > 0.05) {
      const speedTurnFactor = clamp(
        Math.abs(v.speed) / (topSpeed * 0.4),
        0.25,
        1.0,
      );
      const steerDir = v.speed >= 0 ? 1 : -1;
      v.angle += steer * spec.turnRateRad * speedTurnFactor * steerDir * dt;
    }

    // Arcade drift blending between current momentum vector and heading vector
    const targetVx = Math.cos(v.angle) * v.speed;
    const targetVy = Math.sin(v.angle) * v.speed;
    const effectiveDrift = handbrake
      ? Math.min(0.92, spec.driftFactor + 0.35)
      : v.tireBlownTimer > 0
        ? Math.max(spec.driftFactor, 0.85)
        : spec.driftFactor;
    const grip = clamp((1 - effectiveDrift * 0.85) * 14 * dt, 0.05, 1);
    v.vx += (targetVx - v.vx) * grip;
    v.vy += (targetVy - v.vy) * grip;
  }

  // Tilemap collision (effective circular/box hull so car rotates cleanly without catching)
  const hullHalf = Math.min(v.width, v.height) * 0.48;
  const preSpeed = Math.hypot(v.vx, v.vy);
  const moved = moveWithTileCollision(
    grid,
    v.x,
    v.y,
    hullHalf,
    hullHalf,
    v.vx,
    v.vy,
    dt,
  );
  v.x = moved.x;
  v.y = moved.y;
  v.vx = moved.vx;
  v.vy = moved.vy;

  if ((moved.hitX || moved.hitY) && preSpeed > 130) {
    const dmg = Math.round((preSpeed - 130) * 0.08);
    v.hp = Math.max(0, v.hp - dmg);
    v.speed *= 0.35;
    traffic.notifyCrashNear(v.x, v.y);
  } else if (moved.hitX || moved.hitY) {
    v.speed *= 0.7;
  }

  // Roadblock barrier collisions
  for (const rb of roadblocks) {
    const dRb = distance(v.x, v.y, rb.x, rb.y);
    if (dRb < hullHalf + 18) {
      const dx = v.x - rb.x;
      const dy = v.y - rb.y;
      const len = Math.max(1, Math.hypot(dx, dy));
      v.x = rb.x + (dx / len) * (hullHalf + 18);
      v.y = rb.y + (dy / len) * (hullHalf + 18);
      if (preSpeed > 120) {
        v.hp = Math.max(0, v.hp - 10);
      }
      v.speed *= 0.25;
      v.vx *= 0.25;
      v.vy *= 0.25;
    }
  }

  // Vehicle-vs-Vehicle collisions
  const myRadius = Math.max(v.width, v.height) * 0.38;
  for (const other of traffic.pool.active) {
    if (other.id === v.id || other.kind === "helicopter") continue;
    const otherRadius = Math.max(other.width, other.height) * 0.38;
    const minDist = myRadius + otherRadius;
    const dx = other.x - v.x;
    const dy = other.y - v.y;
    const d = Math.hypot(dx, dy);
    if (d > 0 && d < minDist) {
      const overlap = minDist - d;
      const nx = dx / d;
      const ny = dy / d;
      v.x -= nx * overlap * 0.5;
      v.y -= ny * overlap * 0.5;
      if (
        !grid.isSolidTile(
          Math.floor((other.x + nx * overlap * 0.5) / TILE_SIZE),
          Math.floor((other.y + ny * overlap * 0.5) / TILE_SIZE),
        )
      ) {
        other.x += nx * overlap * 0.5;
        other.y += ny * overlap * 0.5;
      }

      const relSpeed = Math.hypot(v.vx - other.vx, v.vy - other.vy);
      if (relSpeed > 110) {
        const dmg = Math.round((relSpeed - 110) * 0.07);
        v.hp = Math.max(0, v.hp - dmg);
        other.hp = Math.max(0, other.hp - dmg);
        v.speed *= 0.5;
        other.speed *= 0.4;
        traffic.notifyCrashNear(v.x, v.y);
      }
    }
  }

  // Vehicle-vs-Pedestrian collisions
  const currentSpeed = Math.hypot(v.vx, v.vy);
  if (currentSpeed > 45) {
    const hitDist = myRadius + 10;
    for (const ped of peds.pool.active) {
      if (ped.knockedDownTimer > 0 || ped.hp <= 0) continue;
      if (distance(v.x, v.y, ped.x, ped.y) <= hitDist) {
        const pedDmg = Math.max(12, Math.round(currentSpeed * 0.16));
        ped.hp = Math.max(0, ped.hp - pedDmg);
        peds.knockDown(ped, cfg.pedKnockdownRecoverySec);
        v.hp = Math.max(0, v.hp - 3);
        traffic.notifyCrashNear(v.x, v.y);
        bus.emit("crime:committed", {
          type: ped.hp <= 0 ? "kill_civilian" : "attack_civilian",
          x: ped.x,
          y: ped.y,
          perpetratorIsPlayer: true,
        });
      }
    }
  }

  player.x = v.x;
  player.y = v.y;
  player.vx = v.vx;
  player.vy = v.vy;
  player.aimAngle = v.angle;

  return v;
}

export function repairVehicle(v: VehicleState): void {
  v.hp = v.maxHp;
  v.tireBlownTimer = 0;
}

export function findVehicleById(
  vehicles: ReadonlySet<VehicleState>,
  id: number,
): VehicleState | undefined {
  for (const v of vehicles) {
    if (v.id === id) return v;
  }
  return undefined;
}

function findSafeExitPosition(
  veh: VehicleState,
  player: PlayerState,
  grid: WorldGrid,
): { x: number; y: number } {
  const perpX = -Math.sin(veh.angle);
  const perpY = Math.cos(veh.angle);
  const fwdX = Math.cos(veh.angle);
  const fwdY = Math.sin(veh.angle);
  const offsetSide = veh.height * 0.5 + player.width * 0.65;
  const offsetEnd = veh.width * 0.5 + player.width * 0.65;

  const candidates = [
    { x: veh.x - perpX * offsetSide, y: veh.y - perpY * offsetSide },
    { x: veh.x + perpX * offsetSide, y: veh.y + perpY * offsetSide },
    { x: veh.x - fwdX * offsetEnd, y: veh.y - fwdY * offsetEnd },
    { x: veh.x + fwdX * offsetEnd, y: veh.y + fwdY * offsetEnd },
  ];

  const half = player.width * 0.45;
  for (const c of candidates) {
    if (!overlapsSolidTile(grid, c.x, c.y, half, half)) {
      return c;
    }
  }
  return { x: veh.x, y: veh.y };
}

function triggerCarTheftReaction(
  x: number,
  y: number,
  peds: ReadonlySet<PedestrianState>,
): void {
  let chased = false;
  for (const ped of peds) {
    if (ped.knockedDownTimer > 0) continue;
    const d = distance(x, y, ped.x, ped.y);
    if (d < 6 * TILE_SIZE && !chased) {
      ped.state = "chase_thief";
      ped.stateTimer = 5.0;
      chased = true;
    } else if (d < 8 * TILE_SIZE) {
      ped.state = "flee";
      ped.stateTimer = 4.0;
      ped.fleeFromX = x;
      ped.fleeFromY = y;
    }
  }
}

function approachZero(val: number, delta: number): number {
  if (Math.abs(val) <= delta) return 0;
  return val - Math.sign(val) * delta;
}
