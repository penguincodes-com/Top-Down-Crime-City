import type { WorldGrid } from "../world/WorldGrid.ts";

export interface TileCoord {
  tx: number;
  ty: number;
}

export interface PathResult {
  waypoints: TileCoord[];
  reachedGoal: boolean;
  nodesExpanded: number;
}

const DIRS: readonly TileCoord[] = [
  { tx: 1, ty: 0 },
  { tx: -1, ty: 0 },
  { tx: 0, ty: 1 },
  { tx: 0, ty: -1 },
];

/**
 * Grid-based A* pathfinder capped at `maxNodes` expansions (default 200).
 * If the cap is reached before finding the exact goal, returns the path to the
 * lowest-heuristic visited node so agents continue making steady progress.
 */
export function findPathAStar(
  grid: WorldGrid,
  startTx: number,
  startTy: number,
  goalTx: number,
  goalTy: number,
  maxNodes = 200,
  canWalk?: (tx: number, ty: number) => boolean,
): PathResult {
  const isWalkable = (tx: number, ty: number): boolean => {
    if (grid.isSolidTile(tx, ty)) return false;
    return canWalk ? canWalk(tx, ty) : true;
  };

  if (startTx === goalTx && startTy === goalTy) {
    return { waypoints: [], reachedGoal: true, nodesExpanded: 0 };
  }

  const w = grid.widthTiles;
  const startKey = startTy * w + startTx;
  const goalKey = goalTy * w + goalTx;

  const gScore = new Map<number, number>();
  const fScore = new Map<number, number>();
  const cameFrom = new Map<number, number>();
  const closed = new Set<number>();
  const open: number[] = [startKey];

  const hCost = (tx: number, ty: number): number =>
    Math.abs(goalTx - tx) + Math.abs(goalTy - ty);

  gScore.set(startKey, 0);
  fScore.set(startKey, hCost(startTx, startTy));

  let bestKey = startKey;
  let bestH = hCost(startTx, startTy);
  let nodesExpanded = 0;

  while (open.length > 0 && nodesExpanded < maxNodes) {
    let bestOpenIdx = 0;
    let lowestF = fScore.get(open[0]!) ?? Infinity;
    for (let i = 1; i < open.length; i++) {
      const f = fScore.get(open[i]!) ?? Infinity;
      if (f < lowestF) {
        lowestF = f;
        bestOpenIdx = i;
      }
    }

    const current = open.splice(bestOpenIdx, 1)[0]!;
    if (current === goalKey) {
      return {
        waypoints: reconstructPath(cameFrom, current, w),
        reachedGoal: true,
        nodesExpanded,
      };
    }

    closed.add(current);
    nodesExpanded++;

    const cx = current % w;
    const cy = Math.floor(current / w);
    const curG = gScore.get(current) ?? 0;

    for (const d of DIRS) {
      const nx = cx + d.tx;
      const ny = cy + d.ty;
      if (nx < 0 || ny < 0 || nx >= w || ny >= grid.heightTiles) continue;
      const nKey = ny * w + nx;
      if (closed.has(nKey)) continue;
      if (!isWalkable(nx, ny) && nKey !== goalKey) continue;

      const tentativeG = curG + 1;
      const prevG = gScore.get(nKey);
      if (prevG === undefined || tentativeG < prevG) {
        cameFrom.set(nKey, current);
        gScore.set(nKey, tentativeG);
        const h = hCost(nx, ny);
        fScore.set(nKey, tentativeG + h);
        if (h < bestH) {
          bestH = h;
          bestKey = nKey;
        }
        if (!open.includes(nKey)) {
          open.push(nKey);
        }
      }
    }
  }

  return {
    waypoints:
      bestKey === startKey ? [] : reconstructPath(cameFrom, bestKey, w),
    reachedGoal: false,
    nodesExpanded,
  };
}

function reconstructPath(
  cameFrom: Map<number, number>,
  endKey: number,
  width: number,
): TileCoord[] {
  const path: TileCoord[] = [];
  let cur: number | undefined = endKey;
  while (cur !== undefined && cameFrom.has(cur)) {
    path.push({ tx: cur % width, ty: Math.floor(cur / width) });
    cur = cameFrom.get(cur);
  }
  path.reverse();
  return path;
}

interface CachedPathEntry {
  goalTx: number;
  goalTy: number;
  waypoints: TileCoord[];
  index: number;
}

/**
 * Caches A* paths per entity ID and only recomputes when the target moves > 3 tiles.
 */
export class PathCache {
  private readonly entries = new Map<number, CachedPathEntry>();
  readonly recomputeThresholdTiles: number;
  readonly maxNodes: number;

  constructor(recomputeThresholdTiles = 3, maxNodes = 200) {
    this.recomputeThresholdTiles = recomputeThresholdTiles;
    this.maxNodes = maxNodes;
  }

  getNextWaypoint(
    entityId: number,
    grid: WorldGrid,
    startTx: number,
    startTy: number,
    goalTx: number,
    goalTy: number,
    canWalk?: (tx: number, ty: number) => boolean,
  ): TileCoord | null {
    const existing = this.entries.get(entityId);
    const goalMovedDist = existing
      ? Math.abs(goalTx - existing.goalTx) + Math.abs(goalTy - existing.goalTy)
      : Infinity;

    let entry = existing;
    if (
      !entry ||
      goalMovedDist > this.recomputeThresholdTiles ||
      entry.index >= entry.waypoints.length
    ) {
      const result = findPathAStar(
        grid,
        startTx,
        startTy,
        goalTx,
        goalTy,
        this.maxNodes,
        canWalk,
      );
      entry = {
        goalTx,
        goalTy,
        waypoints: result.waypoints,
        index: 0,
      };
      this.entries.set(entityId, entry);
    }

    while (entry.index < entry.waypoints.length) {
      const wp = entry.waypoints[entry.index]!;
      if (wp.tx === startTx && wp.ty === startTy) {
        entry.index++;
      } else {
        return wp;
      }
    }
    return null;
  }

  invalidate(entityId: number): void {
    this.entries.delete(entityId);
  }

  clear(): void {
    this.entries.clear();
  }
}
