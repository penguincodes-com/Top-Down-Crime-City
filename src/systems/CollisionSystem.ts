import type { WorldGrid } from "../world/WorldGrid.ts";
import { clamp, TILE_SIZE } from "../utils/math.ts";

export interface MoveResult {
  x: number;
  y: number;
  vx: number;
  vy: number;
  hitX: boolean;
  hitY: boolean;
}

/**
 * Axis-separated AABB collision against solid map tiles.
 * Resolves X first, then Y, allowing smooth sliding along walls and corners.
 */
export function moveWithTileCollision(
  grid: WorldGrid,
  x: number,
  y: number,
  halfW: number,
  halfH: number,
  vx: number,
  vy: number,
  dt: number,
): MoveResult {
  let nextX = clamp(x + vx * dt, halfW, grid.widthPx - halfW);
  let nextVx = vx;
  let hitX = false;

  if (overlapsSolidTile(grid, nextX, y, halfW, halfH)) {
    hitX = true;
    if (vx > 0) {
      const maxRightTile = Math.floor((nextX + halfW - 0.001) / TILE_SIZE);
      nextX = maxRightTile * TILE_SIZE - halfW - 0.001;
    } else if (vx < 0) {
      const minLeftTile = Math.floor((nextX - halfW + 0.001) / TILE_SIZE);
      nextX = (minLeftTile + 1) * TILE_SIZE + halfW + 0.001;
    }
    if (overlapsSolidTile(grid, nextX, y, halfW, halfH)) {
      nextX = x;
    }
    nextVx = 0;
  }

  let nextY = clamp(y + vy * dt, halfH, grid.heightPx - halfH);
  let nextVy = vy;
  let hitY = false;

  if (overlapsSolidTile(grid, nextX, nextY, halfW, halfH)) {
    hitY = true;
    if (vy > 0) {
      const maxBottomTile = Math.floor((nextY + halfH - 0.001) / TILE_SIZE);
      nextY = maxBottomTile * TILE_SIZE - halfH - 0.001;
    } else if (vy < 0) {
      const minTopTile = Math.floor((nextY - halfH + 0.001) / TILE_SIZE);
      nextY = (minTopTile + 1) * TILE_SIZE + halfH + 0.001;
    }
    if (overlapsSolidTile(grid, nextX, nextY, halfW, halfH)) {
      nextY = y;
    }
    nextVy = 0;
  }

  return { x: nextX, y: nextY, vx: nextVx, vy: nextVy, hitX, hitY };
}

export function overlapsSolidTile(
  grid: WorldGrid,
  cx: number,
  cy: number,
  halfW: number,
  halfH: number,
): boolean {
  const epsilon = 0.01;
  const minTx = Math.floor((cx - halfW + epsilon) / TILE_SIZE);
  const maxTx = Math.floor((cx + halfW - epsilon) / TILE_SIZE);
  const minTy = Math.floor((cy - halfH + epsilon) / TILE_SIZE);
  const maxTy = Math.floor((cy + halfH - epsilon) / TILE_SIZE);

  for (let ty = minTy; ty <= maxTy; ty++) {
    for (let tx = minTx; tx <= maxTx; tx++) {
      if (grid.isSolidTile(tx, ty)) return true;
    }
  }
  return false;
}
