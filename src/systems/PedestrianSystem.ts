import {
  createEmptyPedestrian,
  resetPedestrian,
  type PedestrianState,
} from "../entities/PedestrianState.ts";
import type { DistrictId, PlayerState } from "../entities/types.ts";
import type { ChunkCoord } from "../world/ChunkStreamer.ts";
import {
  CHUNK_TILES,
  dirFromVector,
  distance,
  TILE_SIZE,
  tileToWorldCenter,
  worldToTile,
} from "../utils/math.ts";
import { ObjectPool } from "../utils/pool.ts";
import { SeededRandom } from "../utils/random.ts";
import type { WorldGrid } from "../world/WorldGrid.ts";
import { PathCache } from "./Pathfinding.ts";
import type { TrafficLightSystem } from "./TrafficLightSystem.ts";

const DENSITY_BY_DISTRICT: Record<DistrictId, number> = {
  downtown: 12,
  residential: 5,
  harbor: 4,
  industrial: 3,
};

const VARIANTS: Array<"civ0" | "civ1" | "civ2"> = ["civ0", "civ1", "civ2"];

export class PedestrianSystem {
  readonly maxActive = 120;
  readonly pool = new ObjectPool<PedestrianState>(
    createEmptyPedestrian,
    resetPedestrian,
    this.maxActive,
  );
  private readonly pathCache = new PathCache(3, 200);
  private readonly rng = new SeededRandom("pedestrians-v1");
  private nextId = 1000;
  private spawnTimer = 0;

  update(
    dt: number,
    grid: WorldGrid,
    trafficLights: TrafficLightSystem,
    player: PlayerState,
    activeChunks: ChunkCoord[],
    camCenterX: number,
    camCenterY: number,
    viewWidth: number,
    viewHeight: number,
  ): void {
    const despawnHalfW = viewWidth * 1.5;
    const despawnHalfH = viewHeight * 1.5;

    // 1. Update existing pedestrians & despawn out-of-range
    for (const ped of this.pool.active) {
      if (
        Math.abs(ped.x - camCenterX) > despawnHalfW ||
        Math.abs(ped.y - camCenterY) > despawnHalfH ||
        ped.hp <= 0
      ) {
        this.pathCache.invalidate(ped.id);
        this.pool.release(ped);
        continue;
      }

      if (ped.knockedDownTimer > 0) {
        ped.knockedDownTimer = Math.max(0, ped.knockedDownTimer - dt);
        ped.vx = 0;
        ped.vy = 0;
        if (ped.knockedDownTimer === 0) {
          ped.state = "walk";
        }
        continue;
      }

      // Flee from wanted player within 6 tiles
      const distToPlayer = distance(ped.x, ped.y, player.x, player.y);
      if (
        player.wantedStars > 0 &&
        distToPlayer < 6 * TILE_SIZE &&
        ped.state !== "flee"
      ) {
        ped.state = "flee";
        ped.stateTimer = 4.0;
        ped.fleeFromX = player.x;
        ped.fleeFromY = player.y;
      }

      if (ped.state === "flee") {
        ped.stateTimer -= dt;
        const dx = ped.x - ped.fleeFromX;
        const dy = ped.y - ped.fleeFromY;
        const len = Math.max(1, Math.hypot(dx, dy));
        const speed = 135;
        const nx = ped.x + (dx / len) * speed * dt;
        const ny = ped.y + (dy / len) * speed * dt;
        if (!grid.isSolidTile(worldToTile(nx), worldToTile(ped.y))) ped.x = nx;
        if (!grid.isSolidTile(worldToTile(ped.x), worldToTile(ny))) ped.y = ny;
        ped.facing = dirFromVector(dx, dy);
        ped.animTimer += dt * 9;
        if (ped.stateTimer <= 0) {
          ped.state = "walk";
          this.pickNewTarget(ped, grid);
        }
        continue;
      }

      if (ped.state === "chase_thief") {
        ped.stateTimer -= dt;
        const dx = player.x - ped.x;
        const dy = player.y - ped.y;
        const len = Math.max(1, Math.hypot(dx, dy));
        const speed = 120;
        const nx = ped.x + (dx / len) * speed * dt;
        const ny = ped.y + (dy / len) * speed * dt;
        if (!grid.isSolidTile(worldToTile(nx), worldToTile(ped.y))) ped.x = nx;
        if (!grid.isSolidTile(worldToTile(ped.x), worldToTile(ny))) ped.y = ny;
        ped.facing = dirFromVector(dx, dy);
        ped.animTimer += dt * 8;
        if (ped.stateTimer <= 0 || len > 12 * TILE_SIZE) {
          ped.state = "walk";
          this.pickNewTarget(ped, grid);
        }
        continue;
      }

      // Crosswalk wait check
      const curTx = worldToTile(ped.x);
      const curTy = worldToTile(ped.y);
      if (ped.state === "wait_crosswalk") {
        ped.stateTimer -= dt;
        ped.vx = 0;
        ped.vy = 0;
        if (ped.stateTimer <= 0) {
          ped.state = "walk";
        }
        continue;
      }

      // Normal sidewalk walking via cached A*
      const wp = this.pathCache.getNextWaypoint(
        ped.id,
        grid,
        curTx,
        curTy,
        ped.targetTx,
        ped.targetTy,
        (tx, ty) =>
          grid.isSidewalkTile(tx, ty) || isCrosswalkTile(grid, tx, ty),
      );

      if (!wp) {
        this.pickNewTarget(ped, grid);
        continue;
      }

      // If stepping onto a crosswalk tile, check if perpendicular road light is red for cars
      if (
        isCrosswalkTile(grid, wp.tx, wp.ty) &&
        !isCrosswalkTile(grid, curTx, curTy)
      ) {
        const moveDx = wp.tx - curTx;
        const moveDy = wp.ty - curTy;
        const light = findNearbyLight(trafficLights, wp.tx, wp.ty);
        if (light) {
          const carSignal =
            Math.abs(moveDx) >= Math.abs(moveDy)
              ? light.nsColor
              : light.ewColor;
          if (carSignal === "green" || carSignal === "yellow") {
            ped.state = "wait_crosswalk";
            ped.stateTimer = 0.6;
            continue;
          }
        }
      }

      const wx = tileToWorldCenter(wp.tx);
      const wy = tileToWorldCenter(wp.ty);
      const dx = wx - ped.x;
      const dy = wy - ped.y;
      const dist = Math.hypot(dx, dy);
      const speed = 56;
      if (dist > 1) {
        ped.vx = (dx / dist) * speed;
        ped.vy = (dy / dist) * speed;
        ped.x += ped.vx * dt;
        ped.y += ped.vy * dt;
        ped.facing = dirFromVector(dx, dy);
        ped.animTimer += dt * 5;
      }
    }

    // 2. Periodically top up pedestrians per visible chunk
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0 && this.pool.activeCount < this.maxActive) {
      this.spawnTimer = 0.35;
      this.populateChunks(
        grid,
        activeChunks,
        camCenterX,
        camCenterY,
        viewWidth,
        viewHeight,
      );
    }
  }

  alertGunfire(x: number, y: number, radiusTiles = 6): void {
    const rPx = radiusTiles * TILE_SIZE;
    for (const ped of this.pool.active) {
      if (ped.knockedDownTimer > 0) continue;
      if (distance(ped.x, ped.y, x, y) <= rPx) {
        ped.state = "flee";
        ped.stateTimer = 4.5;
        ped.fleeFromX = x;
        ped.fleeFromY = y;
      }
    }
  }

  knockDown(ped: PedestrianState, recoverySec = 3): void {
    ped.knockedDownTimer = recoverySec;
    ped.state = "knocked_down";
    ped.vx = 0;
    ped.vy = 0;
  }

  clearAll(): void {
    this.pathCache.clear();
    this.pool.releaseAll();
  }

  private populateChunks(
    grid: WorldGrid,
    activeChunks: ChunkCoord[],
    camCenterX: number,
    camCenterY: number,
    viewWidth: number,
    viewHeight: number,
  ): void {
    // Count current pedestrians per chunk key
    const chunkCounts = new Map<string, number>();
    for (const ped of this.pool.active) {
      const cx = Math.floor(worldToTile(ped.x) / CHUNK_TILES);
      const cy = Math.floor(worldToTile(ped.y) / CHUNK_TILES);
      const key = `${cx},${cy}`;
      chunkCounts.set(key, (chunkCounts.get(key) ?? 0) + 1);
    }

    const halfVisW = viewWidth * 0.72;
    const halfVisH = viewHeight * 0.72;

    for (const chunk of activeChunks) {
      if (this.pool.activeCount >= this.maxActive) break;
      const chunkCenterX = (chunk.cx + 0.5) * CHUNK_TILES * TILE_SIZE;
      const chunkCenterY = (chunk.cy + 0.5) * CHUNK_TILES * TILE_SIZE;
      if (
        Math.abs(chunkCenterX - camCenterX) >
          halfVisW + CHUNK_TILES * TILE_SIZE * 0.5 ||
        Math.abs(chunkCenterY - camCenterY) >
          halfVisH + CHUNK_TILES * TILE_SIZE * 0.5
      ) {
        continue;
      }

      const midTx = chunk.cx * CHUNK_TILES + 8;
      const midTy = chunk.cy * CHUNK_TILES + 8;
      const district = grid.getDistrictAtTile(midTx, midTy);
      const target = DENSITY_BY_DISTRICT[district];
      const current = chunkCounts.get(chunk.key) ?? 0;

      const toSpawn = Math.min(2, target - current);
      for (let s = 0; s < toSpawn; s++) {
        if (this.pool.activeCount >= this.maxActive) break;
        const pos = this.findSidewalkTileInChunk(grid, chunk.cx, chunk.cy);
        if (!pos) continue;
        const ped = this.pool.acquire();
        ped.id = this.nextId++;
        ped.active = true;
        ped.variant = this.rng.pick(VARIANTS);
        ped.x = tileToWorldCenter(pos.tx);
        ped.y = tileToWorldCenter(pos.ty);
        ped.hp = 60;
        ped.maxHp = 60;
        ped.spawnChunkKey = chunk.key;
        this.pickNewTarget(ped, grid);
      }
    }
  }

  private findSidewalkTileInChunk(
    grid: WorldGrid,
    cx: number,
    cy: number,
  ): { tx: number; ty: number } | null {
    const startX = cx * CHUNK_TILES;
    const startY = cy * CHUNK_TILES;
    for (let tries = 0; tries < 16; tries++) {
      const tx = startX + this.rng.int(1, CHUNK_TILES - 2);
      const ty = startY + this.rng.int(1, CHUNK_TILES - 2);
      if (grid.isSidewalkTile(tx, ty)) {
        return { tx, ty };
      }
    }
    return null;
  }

  private pickNewTarget(ped: PedestrianState, grid: WorldGrid): void {
    const curTx = worldToTile(ped.x);
    const curTy = worldToTile(ped.y);
    for (let tries = 0; tries < 12; tries++) {
      const tx = Math.max(
        2,
        Math.min(grid.widthTiles - 3, curTx + this.rng.int(-16, 16)),
      );
      const ty = Math.max(
        2,
        Math.min(grid.heightTiles - 3, curTy + this.rng.int(-16, 16)),
      );
      if (grid.isSidewalkTile(tx, ty)) {
        ped.targetTx = tx;
        ped.targetTy = ty;
        this.pathCache.invalidate(ped.id);
        return;
      }
    }
    ped.targetTx = curTx;
    ped.targetTy = curTy;
  }
}

function isCrosswalkTile(grid: WorldGrid, tx: number, ty: number): boolean {
  if (tx < 0 || ty < 0 || tx >= grid.widthTiles || ty >= grid.heightTiles)
    return false;
  const g = grid.ground[ty * grid.widthTiles + tx] ?? 0;
  return g === 7 || g === 8;
}

function findNearbyLight(
  trafficLights: TrafficLightSystem,
  tx: number,
  ty: number,
) {
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const l = trafficLights.getLightAtIntersection(tx + dx, ty + dy);
      if (l) return l;
    }
  }
  return undefined;
}
