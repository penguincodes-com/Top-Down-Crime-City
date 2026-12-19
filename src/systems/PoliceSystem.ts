import type { EventBus } from "../core/EventBus.ts";
import {
  createEmptyPolice,
  resetPolice,
  type PoliceState,
  type RoadblockState,
  type SpikeStripState,
} from "../entities/PoliceState.ts";
import type { PlayerState, VehicleKind } from "../entities/types.ts";
import type { VehicleState } from "../entities/VehicleState.ts";
import {
  angleDiff,
  dirFromVector,
  distance,
  TILE_SIZE,
  tileToWorldCenter,
  worldToTile,
} from "../utils/math.ts";
import { ObjectPool } from "../utils/pool.ts";
import { SeededRandom } from "../utils/random.ts";
import type { IntersectionMeta } from "../world/CityMeta.ts";
import type { WorldGrid } from "../world/WorldGrid.ts";
import type { CombatSystem, CombatTarget } from "./CombatSystem.ts";
import { moveWithTileCollision } from "./CollisionSystem.ts";
import { PathCache } from "./Pathfinding.ts";
import type { TrafficSystem } from "./TrafficSystem.ts";

interface StarResponsePlan {
  officers: number;
  cruisers: number;
  swatVans: number;
  heavyArmor: boolean;
  helicopter: boolean;
  roadblocks: number;
  spikeStrips: number;
}

const STAR_PLANS: Record<number, StarResponsePlan> = {
  0: {
    officers: 2,
    cruisers: 0,
    swatVans: 0,
    heavyArmor: false,
    helicopter: false,
    roadblocks: 0,
    spikeStrips: 0,
  },
  1: {
    officers: 2,
    cruisers: 1,
    swatVans: 0,
    heavyArmor: false,
    helicopter: false,
    roadblocks: 0,
    spikeStrips: 0,
  },
  2: {
    officers: 2,
    cruisers: 2,
    swatVans: 0,
    heavyArmor: false,
    helicopter: false,
    roadblocks: 0,
    spikeStrips: 0,
  },
  3: {
    officers: 3,
    cruisers: 4,
    swatVans: 0,
    heavyArmor: false,
    helicopter: false,
    roadblocks: 1,
    spikeStrips: 0,
  },
  4: {
    officers: 4,
    cruisers: 6,
    swatVans: 0,
    heavyArmor: false,
    helicopter: true,
    roadblocks: 1,
    spikeStrips: 2,
  },
  5: {
    officers: 6,
    cruisers: 6,
    swatVans: 2,
    heavyArmor: true,
    helicopter: true,
    roadblocks: 3,
    spikeStrips: 3,
  },
};

const POLICE_FOV_HALF = (45 * Math.PI) / 180; // 90 deg cone

export interface PoliceUpdateResult {
  spottedByPolice: boolean;
  shouldArrestPlayer: boolean;
}

export class PoliceSystem {
  readonly maxOfficers = 20;
  readonly officers = new ObjectPool<PoliceState>(
    createEmptyPolice,
    resetPolice,
    this.maxOfficers,
  );
  readonly roadblocks: RoadblockState[] = [];
  readonly spikeStrips: SpikeStripState[] = [];
  private readonly pathCache = new PathCache(3, 200);
  private readonly rng = new SeededRandom("police-v1");
  private nextOfficerId = 8000;
  private spawnTimer = 0;
  private lastKnownPlayerX = 0;
  private lastKnownPlayerY = 0;
  private heliAngle = 0;

  getPlanForStars(stars: number): StarResponsePlan {
    return STAR_PLANS[Math.max(0, Math.min(5, stars))] ?? STAR_PLANS[0]!;
  }

  spawnFootOfficer(
    x: number,
    y: number,
    variant: "police" | "swat" = "police",
  ): PoliceState | null {
    if (this.officers.activeCount >= this.maxOfficers) return null;
    const cop = this.officers.acquire();
    cop.id = this.nextOfficerId++;
    cop.active = true;
    cop.variant = variant;
    cop.hp = variant === "swat" ? 160 : 80;
    cop.maxHp = cop.hp;
    cop.x = x;
    cop.y = y;
    cop.patrolAnchorX = x;
    cop.patrolAnchorY = y;
    cop.lastKnownX = x;
    cop.lastKnownY = y;
    return cop;
  }

  update(
    dt: number,
    grid: WorldGrid,
    player: PlayerState,
    traffic: TrafficSystem,
    combat: CombatSystem,
    intersections: readonly IntersectionMeta[],
    visibilityMultiplier: number,
    camCenterX: number,
    camCenterY: number,
    viewWidth: number,
    viewHeight: number,
    bus: EventBus,
  ): PoliceUpdateResult {
    const plan = this.getPlanForStars(player.wantedStars);
    const sightRangePx = 10 * visibilityMultiplier * TILE_SIZE;
    let spottedByPolice = false;
    let closeOfficersForArrest = 0;

    // 1. Maintain star-tiered spawns (officers, cruisers, SWAT vans, helicopter, roadblocks, spike strips)
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = 1.0;
      this.reconcileResponders(
        plan,
        grid,
        player,
        traffic,
        intersections,
        camCenterX,
        camCenterY,
        viewWidth,
        viewHeight,
      );
    }

    // 2. Update foot officers FSM
    for (const cop of this.officers.active) {
      if (cop.hp <= 0) {
        this.pathCache.invalidate(cop.id);
        this.officers.release(cop);
        continue;
      }

      if (cop.fireCooldown > 0)
        cop.fireCooldown = Math.max(0, cop.fireCooldown - dt);

      const dToPlayer = distance(cop.x, cop.y, player.x, player.y);
      const canSeePlayer = this.canUnitSeePlayer(
        cop.x,
        cop.y,
        cop.facingAngle,
        player,
        grid,
        sightRangePx,
      );

      if (canSeePlayer && player.wantedStars > 0) {
        spottedByPolice = true;
        this.lastKnownPlayerX = player.x;
        this.lastKnownPlayerY = player.y;
        cop.lastKnownX = player.x;
        cop.lastKnownY = player.y;
        cop.lostSightTimer = 0;
        cop.aiState = "pursue";
      }

      if (dToPlayer < 1.8 * TILE_SIZE && player.wantedStars > 0) {
        closeOfficersForArrest++;
      }

      // FSM state transitions & behaviors
      if (
        player.wantedStars === 0 &&
        (cop.aiState === "pursue" || cop.aiState === "search")
      ) {
        cop.aiState = "return";
      }

      switch (cop.aiState) {
        case "patrol": {
          this.updatePatrolOfficer(cop, grid, dt);
          if (dToPlayer > viewWidth * 1.6) {
            this.pathCache.invalidate(cop.id);
            this.officers.release(cop);
          }
          break;
        }
        case "pursue": {
          if (!canSeePlayer) {
            cop.lostSightTimer += dt;
            if (cop.lostSightTimer > 4.0) {
              cop.aiState = "search";
              cop.stateTimer = 8.0;
              break;
            }
          }
          this.moveOfficerToward(
            cop,
            cop.lastKnownX,
            cop.lastKnownY,
            138,
            grid,
            dt,
          );
          if (
            canSeePlayer &&
            dToPlayer <= 8.5 * TILE_SIZE &&
            dToPlayer > 1.3 * TILE_SIZE &&
            cop.fireCooldown <= 0
          ) {
            const ang = Math.atan2(player.y - cop.y, player.x - cop.x);
            cop.facingAngle = ang;
            cop.facing = dirFromVector(Math.cos(ang), Math.sin(ang));
            cop.fireCooldown = cop.variant === "swat" ? 0.45 : 0.9;
            combat.spawnProjectile({
              weaponId: cop.variant === "swat" ? "smg" : "pistol",
              fromPlayer: false,
              ownerId: cop.id,
              x: cop.x + Math.cos(ang) * 16,
              y: cop.y + Math.sin(ang) * 16,
              angle: ang,
              speed: 620,
              damage: cop.variant === "swat" ? 14 : 11,
              rangePx: 340,
            });
            bus.emit("weapon:fired", {
              weaponId: "pistol",
              x: cop.x,
              y: cop.y,
              angle: ang,
              isPlayer: false,
            });
          }
          break;
        }
        case "search": {
          cop.stateTimer -= dt;
          this.moveOfficerToward(
            cop,
            cop.lastKnownX,
            cop.lastKnownY,
            105,
            grid,
            dt,
          );
          if (distance(cop.x, cop.y, cop.lastKnownX, cop.lastKnownY) < 28) {
            cop.facingAngle += dt * 1.8;
          }
          if (cop.stateTimer <= 0) {
            cop.aiState = "return";
          }
          break;
        }
        case "return": {
          this.moveOfficerToward(
            cop,
            cop.patrolAnchorX,
            cop.patrolAnchorY,
            85,
            grid,
            dt,
          );
          if (
            distance(cop.x, cop.y, cop.patrolAnchorX, cop.patrolAnchorY) < 24
          ) {
            cop.aiState = "patrol";
          }
          break;
        }
      }
    }

    // 3. Update police cruisers, SWAT vans, and helicopter
    for (const veh of traffic.pool.active) {
      if (!veh.isPolice) continue;

      if (veh.kind === "helicopter") {
        if (!plan.helicopter || player.wantedStars === 0) {
          traffic.pool.release(veh);
          continue;
        }
        this.heliAngle += dt * 1.1;
        const targetX = player.x + Math.cos(this.heliAngle) * 110;
        const targetY = player.y + Math.sin(this.heliAngle) * 110;
        const dx = targetX - veh.x;
        const dy = targetY - veh.y;
        const d = Math.hypot(dx, dy);
        if (d > 4) {
          const speed = Math.min(260, d * 2.2);
          veh.vx = (dx / d) * speed;
          veh.vy = (dy / d) * speed;
          veh.x += veh.vx * dt;
          veh.y += veh.vy * dt;
          veh.angle = Math.atan2(player.y - veh.y, player.x - veh.x);
        }
        if (distance(veh.x, veh.y, player.x, player.y) <= sightRangePx * 1.35) {
          spottedByPolice = true;
          this.lastKnownPlayerX = player.x;
          this.lastKnownPlayerY = player.y;
        }
        continue;
      }

      // Ground police vehicles (cruiser / swat_van)
      if (player.wantedStars === 0 || veh.hp <= 0) {
        if (distance(veh.x, veh.y, camCenterX, camCenterY) > viewWidth * 1.5) {
          traffic.pool.release(veh);
        } else {
          veh.speed = 0;
          veh.sirenActive = false;
        }
        continue;
      }

      veh.sirenActive = true;
      const dToPlayer = distance(veh.x, veh.y, player.x, player.y);
      const canSee =
        dToPlayer <= sightRangePx * 1.15 &&
        grid.hasLineOfSight(veh.x, veh.y, player.x, player.y);
      if (canSee) {
        spottedByPolice = true;
        this.lastKnownPlayerX = player.x;
        this.lastKnownPlayerY = player.y;
      }

      const goalX = canSee ? player.x : this.lastKnownPlayerX || player.x;
      const goalY = canSee ? player.y : this.lastKnownPlayerY || player.y;
      const desiredAngle = Math.atan2(goalY - veh.y, goalX - veh.x);
      const diff = angleDiff(veh.angle, desiredAngle);
      veh.angle += Math.sign(diff) * Math.min(Math.abs(diff), 2.8 * dt);

      const chaseSpeed =
        dToPlayer < 95 ? 70 : veh.kind === "swat_van" ? 240 : 300;
      veh.speed = chaseSpeed;
      veh.vx = Math.cos(veh.angle) * veh.speed;
      veh.vy = Math.sin(veh.angle) * veh.speed;
      const moved = moveWithTileCollision(
        grid,
        veh.x,
        veh.y,
        14,
        14,
        veh.vx,
        veh.vy,
        dt,
      );
      veh.x = moved.x;
      veh.y = moved.y;
      if (moved.hitX || moved.hitY) {
        // Steer around blocked tile
        veh.angle += 1.4 * dt;
      }

      if (
        dToPlayer < 2.2 * TILE_SIZE &&
        Math.hypot(player.vx, player.vy) < 40
      ) {
        closeOfficersForArrest++;
      }
    }

    // 4. Spike strip vehicle interaction
    if (player.vehicleId !== null) {
      for (const veh of traffic.pool.active) {
        if (veh.id !== player.vehicleId) continue;
        for (const strip of this.spikeStrips) {
          if (strip.triggered) continue;
          if (distance(veh.x, veh.y, strip.x, strip.y) < 30) {
            strip.triggered = true;
            veh.tireBlownTimer = 5.0;
            veh.speed *= 0.35;
            bus.emit("ui:toast", {
              text: "Tires punctured by police spike strip!",
              tone: "danger",
            });
          }
        }
      }
    }

    // Check reckless driving in front of police
    if (player.vehicleId !== null && Math.hypot(player.vx, player.vy) > 290) {
      for (const cop of this.officers.active) {
        if (distance(cop.x, cop.y, player.x, player.y) < 7 * TILE_SIZE) {
          bus.emit("crime:committed", {
            type: "reckless_driving",
            x: player.x,
            y: player.y,
            perpetratorIsPlayer: true,
          });
          break;
        }
      }
    }

    const playerSpeed = Math.hypot(player.vx, player.vy);
    const shouldArrestPlayer =
      player.wantedStars > 0 &&
      (player.hp <= 0 ||
        (player.knockedDownTimer > 0 && closeOfficersForArrest >= 1) ||
        (closeOfficersForArrest >= 2 && playerSpeed < 22));

    return { spottedByPolice, shouldArrestPlayer };
  }

  getCombatTargets(): CombatTarget[] {
    const out: CombatTarget[] = [];
    for (const cop of this.officers.active) {
      if (!cop.active || cop.hp <= 0) continue;
      out.push({
        id: cop.id,
        x: cop.x,
        y: cop.y,
        radius: 14,
        hp: cop.hp,
        isPolice: true,
        onHit: (damage, knockVx, knockVy) => {
          cop.hp = Math.max(0, cop.hp - damage);
          cop.x += knockVx * 0.12;
          cop.y += knockVy * 0.12;
          cop.aiState = "pursue";
        },
      });
    }
    return out;
  }

  clearWantedAssets(traffic: TrafficSystem): void {
    this.roadblocks.length = 0;
    this.spikeStrips.length = 0;
    for (const v of traffic.pool.active) {
      if (v.isPolice) {
        traffic.pool.release(v);
      }
    }
    for (const cop of this.officers.active) {
      cop.aiState = "return";
    }
  }

  clearAll(): void {
    this.pathCache.clear();
    this.officers.releaseAll();
    this.roadblocks.length = 0;
    this.spikeStrips.length = 0;
  }

  private reconcileResponders(
    plan: StarResponsePlan,
    grid: WorldGrid,
    player: PlayerState,
    traffic: TrafficSystem,
    intersections: readonly IntersectionMeta[],
    camCenterX: number,
    camCenterY: number,
    viewWidth: number,
    viewHeight: number,
  ): void {
    // Foot officers
    const desiredOfficers = Math.min(this.maxOfficers, plan.officers);
    while (this.officers.activeCount < desiredOfficers) {
      const pos = this.findSpawnNearRing(
        grid,
        camCenterX,
        camCenterY,
        viewWidth * 0.45,
        viewHeight * 0.45,
        false,
      );
      if (!pos) break;
      const cop = this.spawnFootOfficer(
        pos.x,
        pos.y,
        plan.heavyArmor ? "swat" : "police",
      );
      if (cop && player.wantedStars > 0) {
        cop.aiState = "pursue";
        cop.lastKnownX = player.x;
        cop.lastKnownY = player.y;
      }
    }

    // Cruisers & SWAT vans
    let cruisers = 0;
    let swatVans = 0;
    let hasHeli = false;
    for (const v of traffic.pool.active) {
      if (!v.isPolice) continue;
      if (v.kind === "cruiser") cruisers++;
      else if (v.kind === "swat_van") swatVans++;
      else if (v.kind === "helicopter") hasHeli = true;
    }

    while (
      cruisers < plan.cruisers &&
      traffic.pool.activeCount < traffic.maxVehicles - 2
    ) {
      const pos = this.findSpawnNearRing(
        grid,
        camCenterX,
        camCenterY,
        viewWidth * 0.55,
        viewHeight * 0.55,
        true,
      );
      if (!pos) break;
      traffic.spawnVehicleAt("cruiser", pos.x, pos.y, 0, { isPolice: true });
      cruisers++;
    }

    while (
      swatVans < plan.swatVans &&
      traffic.pool.activeCount < traffic.maxVehicles - 1
    ) {
      const pos = this.findSpawnNearRing(
        grid,
        camCenterX,
        camCenterY,
        viewWidth * 0.55,
        viewHeight * 0.55,
        true,
      );
      if (!pos) break;
      traffic.spawnVehicleAt("swat_van", pos.x, pos.y, 0, { isPolice: true });
      swatVans++;
    }

    if (
      plan.helicopter &&
      !hasHeli &&
      traffic.pool.activeCount < traffic.maxVehicles
    ) {
      traffic.spawnVehicleAt("helicopter", player.x + 360, player.y - 360, 0, {
        isPolice: true,
      });
    }

    // Roadblocks at nearest intersections
    if (plan.roadblocks === 0) {
      this.roadblocks.length = 0;
    } else if (this.roadblocks.length < plan.roadblocks * 2) {
      this.roadblocks.length = 0;
      const sorted = [...intersections]
        .map((inter) => ({
          inter,
          d: distance(
            tileToWorldCenter(inter.tx),
            tileToWorldCenter(inter.ty),
            player.x,
            player.y,
          ),
        }))
        .filter((item) => item.d > 4 * TILE_SIZE && item.d < 22 * TILE_SIZE)
        .sort((a, b) => a.d - b.d)
        .slice(0, plan.roadblocks);

      for (const { inter } of sorted) {
        this.roadblocks.push({
          id: `rb_${inter.id}_a`,
          x: tileToWorldCenter(inter.tx),
          y: tileToWorldCenter(inter.ty),
          width: 28,
          height: 16,
          tx: inter.tx,
          ty: inter.ty,
        });
        this.roadblocks.push({
          id: `rb_${inter.id}_b`,
          x: tileToWorldCenter(inter.tx + 1),
          y: tileToWorldCenter(inter.ty + 1),
          width: 28,
          height: 16,
          tx: inter.tx + 1,
          ty: inter.ty + 1,
        });
      }
    }

    // Spike strips
    if (plan.spikeStrips === 0) {
      this.spikeStrips.length = 0;
    } else if (this.spikeStrips.length < plan.spikeStrips) {
      const roadPos = this.findSpawnNearRing(
        grid,
        player.x,
        player.y,
        160,
        160,
        true,
      );
      if (roadPos) {
        this.spikeStrips.push({
          id: `spike_${this.spikeStrips.length}_${Math.round(roadPos.x)}`,
          x: roadPos.x,
          y: roadPos.y,
          angle: 0,
          triggered: false,
        });
      }
    }
  }

  private canUnitSeePlayer(
    ux: number,
    uy: number,
    facingAngle: number,
    player: PlayerState,
    grid: WorldGrid,
    sightRangePx: number,
  ): boolean {
    const d = distance(ux, uy, player.x, player.y);
    if (d > sightRangePx) return false;
    if (!grid.hasLineOfSight(ux, uy, player.x, player.y)) return false;
    if (d < 2.2 * TILE_SIZE) return true;
    const ang = Math.atan2(player.y - uy, player.x - ux);
    return Math.abs(angleDiff(facingAngle, ang)) <= POLICE_FOV_HALF;
  }

  private updatePatrolOfficer(
    cop: PoliceState,
    grid: WorldGrid,
    dt: number,
  ): void {
    cop.stateTimer -= dt;
    if (cop.stateTimer <= 0) {
      cop.stateTimer = 2.5;
      const ang = this.rng.range(-Math.PI, Math.PI);
      cop.lastKnownX = cop.patrolAnchorX + Math.cos(ang) * 4 * TILE_SIZE;
      cop.lastKnownY = cop.patrolAnchorY + Math.sin(ang) * 4 * TILE_SIZE;
    }
    this.moveOfficerToward(cop, cop.lastKnownX, cop.lastKnownY, 55, grid, dt);
  }

  private moveOfficerToward(
    cop: PoliceState,
    targetX: number,
    targetY: number,
    speed: number,
    grid: WorldGrid,
    dt: number,
  ): void {
    const wp = this.pathCache.getNextWaypoint(
      cop.id,
      grid,
      worldToTile(cop.x),
      worldToTile(cop.y),
      worldToTile(targetX),
      worldToTile(targetY),
    );
    const destX = wp ? tileToWorldCenter(wp.tx) : targetX;
    const destY = wp ? tileToWorldCenter(wp.ty) : targetY;
    const dx = destX - cop.x;
    const dy = destY - cop.y;
    const d = Math.hypot(dx, dy);
    if (d < 2) {
      cop.vx = 0;
      cop.vy = 0;
      return;
    }

    cop.vx = (dx / d) * speed;
    cop.vy = (dy / d) * speed;
    const moved = moveWithTileCollision(
      grid,
      cop.x,
      cop.y,
      10,
      10,
      cop.vx,
      cop.vy,
      dt,
    );
    cop.x = moved.x;
    cop.y = moved.y;
    cop.facingAngle = Math.atan2(dy, dx);
    cop.facing = dirFromVector(dx, dy);
    cop.animTimer += dt * 6;
  }

  private findSpawnNearRing(
    grid: WorldGrid,
    cx: number,
    cy: number,
    minDistX: number,
    minDistY: number,
    roadOnly: boolean,
  ): { x: number; y: number } | null {
    const cTx = worldToTile(cx);
    const cTy = worldToTile(cy);
    for (let i = 0; i < 20; i++) {
      const ang = this.rng.range(-Math.PI, Math.PI);
      const rTiles = this.rng.range(10, 18);
      const tx = Math.max(
        2,
        Math.min(grid.widthTiles - 3, Math.round(cTx + Math.cos(ang) * rTiles)),
      );
      const ty = Math.max(
        2,
        Math.min(
          grid.heightTiles - 3,
          Math.round(cTy + Math.sin(ang) * rTiles),
        ),
      );
      const wx = tileToWorldCenter(tx);
      const wy = tileToWorldCenter(ty);
      if (
        Math.abs(wx - cx) < minDistX * 0.5 &&
        Math.abs(wy - cy) < minDistY * 0.5
      )
        continue;
      if (roadOnly ? grid.isRoadTile(tx, ty) : grid.isSidewalkTile(tx, ty)) {
        return { x: wx, y: wy };
      }
    }
    return null;
  }
}

export type { VehicleKind, VehicleState };
