import vehiclesData from "../../data/vehicles.json";
import type { VehicleKind } from "../entities/types.ts";
import {
  createEmptyVehicle,
  resetVehicle,
  type VehicleSpec,
  type VehicleState,
} from "../entities/VehicleState.ts";
import type { ChunkCoord } from "../world/ChunkStreamer.ts";
import type { ParkedSpotMeta } from "../world/CityMeta.ts";
import {
  CHUNK_TILES,
  distance,
  TILE_SIZE,
  tileToWorldCenter,
  worldToTile,
} from "../utils/math.ts";
import { ObjectPool } from "../utils/pool.ts";
import { SeededRandom } from "../utils/random.ts";
import type { WorldGrid } from "../world/WorldGrid.ts";
import type { PedestrianState } from "../entities/PedestrianState.ts";
import type { TrafficLightSystem } from "./TrafficLightSystem.ts";

const SPECS = vehiclesData as Record<VehicleKind, VehicleSpec>;
const NPC_KINDS: VehicleKind[] = [
  "compact",
  "sedan",
  "sports",
  "van",
  "motorcycle",
];

export function getVehicleSpec(kind: VehicleKind): VehicleSpec {
  return SPECS[kind];
}

export class TrafficSystem {
  readonly maxVehicles = 40;
  readonly pool = new ObjectPool<VehicleState>(
    createEmptyVehicle,
    resetVehicle,
    this.maxVehicles,
  );
  private readonly rng = new SeededRandom("traffic-v1");
  private nextVehicleId = 2000;
  private spawnTimer = 0;
  private parkedInitialized = false;

  spawnParkedVehicles(spots: ParkedSpotMeta[], grid: WorldGrid): void {
    if (this.parkedInitialized) return;
    this.parkedInitialized = true;
    const maxParked = Math.min(14, spots.length);
    for (let i = 0; i < maxParked; i++) {
      const spot = spots[i]!;
      if (grid.isSolidTile(spot.tx, spot.ty)) continue;
      const kind = NPC_KINDS[i % NPC_KINDS.length]!;
      this.spawnVehicleAt(
        kind,
        tileToWorldCenter(spot.tx),
        tileToWorldCenter(spot.ty),
        spot.angle,
        { isParked: true, isNpcTraffic: false },
      );
    }
  }

  spawnVehicleAt(
    kind: VehicleKind,
    x: number,
    y: number,
    angle: number,
    opts: {
      isParked?: boolean;
      isNpcTraffic?: boolean;
      isPolice?: boolean;
    } = {},
  ): VehicleState | null {
    if (this.pool.activeCount >= this.maxVehicles) return null;
    const spec = getVehicleSpec(kind);
    const v = this.pool.acquire();
    v.id = this.nextVehicleId++;
    v.active = true;
    v.kind = kind;
    v.x = x;
    v.y = y;
    v.angle = angle;
    v.width = spec.width;
    v.height = spec.height;
    v.hp = spec.maxHp;
    v.maxHp = spec.maxHp;
    v.isParked = Boolean(opts.isParked);
    v.isNpcTraffic = Boolean(opts.isNpcTraffic);
    v.isPolice = Boolean(opts.isPolice);
    v.laneDirX = Math.round(Math.cos(angle));
    v.laneDirY = Math.round(Math.sin(angle));
    return v;
  }

  notifyCrashNear(x: number, y: number, radiusPx = 5 * TILE_SIZE): void {
    for (const v of this.pool.active) {
      if (v.isNpcTraffic && distance(v.x, v.y, x, y) <= radiusPx) {
        v.crashSlowTimer = 3.0;
      }
    }
  }

  update(
    dt: number,
    grid: WorldGrid,
    trafficLights: TrafficLightSystem,
    pedestrians: ReadonlySet<PedestrianState>,
    activeChunks: ChunkCoord[],
    camCenterX: number,
    camCenterY: number,
    viewWidth: number,
    viewHeight: number,
    playerVehicleId: number | null,
  ): void {
    const despawnHalfW = viewWidth * 1.5;
    const despawnHalfH = viewHeight * 1.5;

    for (const v of this.pool.active) {
      if (v.crashSlowTimer > 0)
        v.crashSlowTimer = Math.max(0, v.crashSlowTimer - dt);
      if (v.turnCooldown > 0) v.turnCooldown = Math.max(0, v.turnCooldown - dt);

      // Keep player-driven, police, or nearby parked vehicles; recycle distant NPC traffic
      if (v.id !== playerVehicleId && !v.isPolice && v.isNpcTraffic) {
        if (
          Math.abs(v.x - camCenterX) > despawnHalfW ||
          Math.abs(v.y - camCenterY) > despawnHalfH
        ) {
          this.pool.release(v);
          continue;
        }
      }

      if (!v.isNpcTraffic || v.driverId === 1 || v.hp <= 0) {
        continue;
      }

      this.updateNpcTrafficVehicle(v, dt, grid, trafficLights, pedestrians);
    }

    // Spawn NPC traffic in active chunks up to traffic cap (leaving room for parked/police cars)
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = 0.55;
      const npcCount = this.countNpcTraffic();
      if (npcCount < 20 && this.pool.activeCount < this.maxVehicles - 8) {
        this.trySpawnTrafficInChunks(
          grid,
          activeChunks,
          camCenterX,
          camCenterY,
        );
      }
    }
  }

  clearAll(): void {
    this.parkedInitialized = false;
    this.pool.releaseAll();
  }

  private countNpcTraffic(): number {
    let n = 0;
    for (const v of this.pool.active) {
      if (v.isNpcTraffic) n++;
    }
    return n;
  }

  private updateNpcTrafficVehicle(
    v: VehicleState,
    dt: number,
    grid: WorldGrid,
    trafficLights: TrafficLightSystem,
    pedestrians: ReadonlySet<PedestrianState>,
  ): void {
    const spec = getVehicleSpec(v.kind);
    let desiredSpeed = Math.min(spec.topSpeedPx * 0.52, 185);
    if (v.crashSlowTimer > 0) desiredSpeed *= 0.25;

    const tx = worldToTile(v.x);
    const ty = worldToTile(v.y);

    // 1. Check traffic light 1-2 tiles ahead before entering intersection
    const lookTx = tx + v.laneDirX * 2;
    const lookTy = ty + v.laneDirY * 2;
    if (isIntersectionTile(lookTx, lookTy) && !isIntersectionTile(tx, ty)) {
      const sig = trafficLights.getSignalForDirection(
        lookTx,
        lookTy,
        v.laneDirX,
        v.laneDirY,
      );
      if (sig === "red" || sig === "yellow") {
        desiredSpeed = 0;
      }
    }

    // 2. Maintain 2-tile following distance behind any vehicle ahead
    const minFollowPx = 2 * TILE_SIZE + v.width * 0.6;
    for (const other of this.pool.active) {
      if (other.id === v.id) continue;
      const dx = other.x - v.x;
      const dy = other.y - v.y;
      const forwardDist = dx * v.laneDirX + dy * v.laneDirY;
      const lateralDist = Math.abs(dx * -v.laneDirY + dy * v.laneDirX);
      if (
        forwardDist > 0 &&
        forwardDist < minFollowPx &&
        lateralDist < TILE_SIZE * 0.85
      ) {
        desiredSpeed = 0;
        break;
      }
    }

    // 3. Slow/swerve slightly if pedestrian is directly ahead in lane
    let lateralSwerve = 0;
    for (const ped of pedestrians) {
      const dx = ped.x - v.x;
      const dy = ped.y - v.y;
      const forwardDist = dx * v.laneDirX + dy * v.laneDirY;
      const lateralSigned = dx * -v.laneDirY + dy * v.laneDirX;
      if (
        forwardDist > 0 &&
        forwardDist < 2.2 * TILE_SIZE &&
        Math.abs(lateralSigned) < 20
      ) {
        desiredSpeed = Math.min(desiredSpeed, 45);
        lateralSwerve = lateralSigned >= 0 ? -24 : 24;
      }
    }

    // 4. Optional turn at intersection center aligned with outgoing lane
    if (isIntersectionTile(tx, ty) && v.turnCooldown <= 0) {
      const modX = tx % 16;
      const modY = ty % 16;
      // Pick valid turn when aligned with destination lane tile
      if (
        (v.laneDirX !== 0 && modX === 7) ||
        (v.laneDirY !== 0 && modY === 8)
      ) {
        if (this.rng.chance(0.28)) {
          // Turn right or left onto valid lane if road continues
          const candidates =
            v.laneDirX !== 0
              ? [
                  {
                    dx: 0,
                    dy: 1,
                    ok: modX === 7 && grid.isRoadTile(tx, ty + 3),
                  },
                  {
                    dx: 0,
                    dy: -1,
                    ok: modX === 8 && grid.isRoadTile(tx, ty - 3),
                  },
                ]
              : [
                  {
                    dx: 1,
                    dy: 0,
                    ok: modY === 8 && grid.isRoadTile(tx + 3, ty),
                  },
                  {
                    dx: -1,
                    dy: 0,
                    ok: modY === 7 && grid.isRoadTile(tx - 3, ty),
                  },
                ];
          const valid = candidates.filter((c) => c.ok);
          if (valid.length > 0) {
            const pick = valid[0]!;
            v.laneDirX = pick.dx;
            v.laneDirY = pick.dy;
            v.angle = Math.atan2(pick.dy, pick.dx);
            v.x = tileToWorldCenter(tx);
            v.y = tileToWorldCenter(ty);
            v.turnCooldown = 1.2;
          }
        }
      }
    }

    // Check road ahead before driving off map or into wall
    const frontTx = worldToTile(v.x + v.laneDirX * (v.width * 0.65 + 8));
    const frontTy = worldToTile(v.y + v.laneDirY * (v.width * 0.65 + 8));
    if (
      grid.isSolidTile(frontTx, frontTy) ||
      !grid.isRoadTile(frontTx, frontTy)
    ) {
      // Reverse lane direction at dead-end/boundary
      v.laneDirX = -v.laneDirX;
      v.laneDirY = -v.laneDirY;
      v.angle = Math.atan2(v.laneDirY, v.laneDirX);
      v.speed = 0;
      return;
    }

    const rate = desiredSpeed > v.speed ? spec.accelPx : spec.brakePx;
    if (v.speed < desiredSpeed) {
      v.speed = Math.min(desiredSpeed, v.speed + rate * dt);
    } else {
      v.speed = Math.max(desiredSpeed, v.speed - rate * dt);
    }

    v.vx = v.laneDirX * v.speed + -v.laneDirY * lateralSwerve;
    v.vy = v.laneDirY * v.speed + v.laneDirX * lateralSwerve;
    v.x += v.vx * dt;
    v.y += v.vy * dt;
  }

  private trySpawnTrafficInChunks(
    grid: WorldGrid,
    activeChunks: ChunkCoord[],
    camCenterX: number,
    camCenterY: number,
  ): void {
    if (activeChunks.length === 0) return;
    const chunk = this.rng.pick(activeChunks);
    // Avoid spawning right on top of the camera center
    const chunkCx = (chunk.cx + 0.5) * CHUNK_TILES * TILE_SIZE;
    const chunkCy = (chunk.cy + 0.5) * CHUNK_TILES * TILE_SIZE;
    if (distance(chunkCx, chunkCy, camCenterX, camCenterY) < 260) return;

    const baseTx = chunk.cx * CHUNK_TILES;
    const baseTy = chunk.cy * CHUNK_TILES;
    const horizontal = this.rng.chance(0.5);
    let tx: number;
    let ty: number;
    let angle: number;

    if (horizontal) {
      const eastbound = this.rng.chance(0.5);
      tx = baseTx + this.rng.int(2, 13);
      ty = baseTy + (eastbound ? 8 : 7);
      angle = eastbound ? 0 : Math.PI;
    } else {
      const southbound = this.rng.chance(0.5);
      tx = baseTx + (southbound ? 7 : 8);
      ty = baseTy + this.rng.int(2, 13);
      angle = southbound ? Math.PI * 0.5 : -Math.PI * 0.5;
    }

    if (!grid.isRoadTile(tx, ty)) return;
    const wx = tileToWorldCenter(tx);
    const wy = tileToWorldCenter(ty);
    for (const existing of this.pool.active) {
      if (distance(existing.x, existing.y, wx, wy) < 3 * TILE_SIZE) return;
    }

    const kind = this.rng.pick(NPC_KINDS);
    this.spawnVehicleAt(kind, wx, wy, angle, { isNpcTraffic: true });
  }
}

function isIntersectionTile(tx: number, ty: number): boolean {
  const mx = ((tx % 16) + 16) % 16;
  const my = ((ty % 16) + 16) % 16;
  return (mx === 7 || mx === 8) && (my === 7 || my === 8);
}
