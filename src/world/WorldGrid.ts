import type { DistrictId } from "../entities/types.ts";
import { TILE_SIZE, worldToTile } from "../utils/math.ts";

export const SOLID_TILE_GIDS = new Set<number>([
  9, // water
  14, // wall_downtown
  15, // wall_residential
  16, // wall_industrial
  17, // wall_harbor
  18, // fence
  19, // tree
  27, // crate
  28, // crane_base
  29, // roadblock_barrier
  30, // hedge
]);

export const ROAD_TILE_GIDS = new Set<number>([3, 4, 5, 6, 7, 8, 11]);
export const SIDEWALK_TILE_GIDS = new Set<number>([
  2, 10, 12, 13, 20, 21, 22, 23, 24, 25, 26,
]);
export const GRASS_TILE_GIDS = new Set<number>([1]);

export interface TiledLayer {
  name: string;
  type: string;
  data?: number[];
  objects?: TiledObject[];
  width?: number;
  height?: number;
}

export interface TiledObject {
  id: number;
  name: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TiledMapJson {
  width: number;
  height: number;
  tilewidth: number;
  tileheight: number;
  layers: TiledLayer[];
}

export interface WorldGrid {
  readonly widthTiles: number;
  readonly heightTiles: number;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly ground: Uint16Array;
  readonly walls: Uint16Array;
  readonly heights: Uint8Array;
  readonly spawns: TiledObject[];
  isSolidTile(tx: number, ty: number): boolean;
  isRoadTile(tx: number, ty: number): boolean;
  isSidewalkTile(tx: number, ty: number): boolean;
  getSurfaceAtWorld(wx: number, wy: number): "road" | "sidewalk" | "grass";
  getDistrictAtTile(tx: number, ty: number): DistrictId;
  hasLineOfSight(ax: number, ay: number, bx: number, by: number): boolean;
}

export function createWorldGridFromTiled(map: TiledMapJson): WorldGrid {
  const widthTiles = map.width;
  const heightTiles = map.height;
  const total = widthTiles * heightTiles;
  const ground = new Uint16Array(total);
  const walls = new Uint16Array(total);
  let spawns: TiledObject[] = [];

  for (const layer of map.layers) {
    if (layer.type === "tilelayer" && layer.data) {
      const target =
        layer.name === "walls"
          ? walls
          : layer.name === "ground"
            ? ground
            : null;
      if (target) {
        const len = Math.min(total, layer.data.length);
        for (let i = 0; i < len; i++) {
          target[i] = layer.data[i] ?? 0;
        }
      }
    } else if (layer.type === "objectgroup" && layer.objects) {
      spawns = spawns.concat(layer.objects);
    }
  }

  return createWorldGrid(widthTiles, heightTiles, ground, walls, spawns);
}

export function createWorldGrid(
  widthTiles: number,
  heightTiles: number,
  ground: Uint16Array,
  walls: Uint16Array,
  spawns: TiledObject[] = [],
  districtResolver?: (tx: number, ty: number) => DistrictId,
  heights?: Uint8Array,
): WorldGrid {
  const widthPx = widthTiles * TILE_SIZE;
  const heightPx = heightTiles * TILE_SIZE;
  const heightGrid = heights ?? new Uint8Array(widthTiles * heightTiles);

  const isSolidTile = (tx: number, ty: number): boolean => {
    if (tx < 0 || ty < 0 || tx >= widthTiles || ty >= heightTiles) return true;
    const idx = ty * widthTiles + tx;
    const w = walls[idx] ?? 0;
    if (w > 0 && SOLID_TILE_GIDS.has(w)) return true;
    const g = ground[idx] ?? 0;
    // Bridge (11) or pier (10) on ground overrides water unless wall layer explicitly blocks
    if (g === 9 && w === 0) return true;
    return false;
  };

  const isRoadTile = (tx: number, ty: number): boolean => {
    if (tx < 0 || ty < 0 || tx >= widthTiles || ty >= heightTiles) return false;
    const g = ground[ty * widthTiles + tx] ?? 0;
    return ROAD_TILE_GIDS.has(g) && !isSolidTile(tx, ty);
  };

  const isSidewalkTile = (tx: number, ty: number): boolean => {
    if (tx < 0 || ty < 0 || tx >= widthTiles || ty >= heightTiles) return false;
    const g = ground[ty * widthTiles + tx] ?? 0;
    return SIDEWALK_TILE_GIDS.has(g) && !isSolidTile(tx, ty);
  };

  const getSurfaceAtWorld = (
    wx: number,
    wy: number,
  ): "road" | "sidewalk" | "grass" => {
    const tx = worldToTile(wx);
    const ty = worldToTile(wy);
    if (tx < 0 || ty < 0 || tx >= widthTiles || ty >= heightTiles)
      return "sidewalk";
    const g = ground[ty * widthTiles + tx] ?? 0;
    if (ROAD_TILE_GIDS.has(g)) return "road";
    if (GRASS_TILE_GIDS.has(g)) return "grass";
    return "sidewalk";
  };

  const getDistrictAtTile = (tx: number, ty: number): DistrictId => {
    if (districtResolver) return districtResolver(tx, ty);
    if (tx < widthTiles * 0.5 && ty < heightTiles * 0.5) return "downtown";
    if (tx >= widthTiles * 0.5 && ty < heightTiles * 0.5) return "residential";
    if (tx < widthTiles * 0.5 && ty >= heightTiles * 0.5) return "industrial";
    return "harbor";
  };

  const hasLineOfSight = (
    ax: number,
    ay: number,
    bx: number,
    by: number,
  ): boolean => {
    const dx = bx - ax;
    const dy = by - ay;
    const dist = Math.hypot(dx, dy);
    if (dist < 1) return true;
    const stepPx = TILE_SIZE * 0.35;
    const steps = Math.ceil(dist / stepPx);
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const sx = ax + dx * t;
      const sy = ay + dy * t;
      if (isSolidTile(worldToTile(sx), worldToTile(sy))) {
        return false;
      }
    }
    return true;
  };

  return {
    widthTiles,
    heightTiles,
    widthPx,
    heightPx,
    ground,
    walls,
    heights: heightGrid,
    spawns,
    isSolidTile,
    isRoadTile,
    isSidewalkTile,
    getSurfaceAtWorld,
    getDistrictAtTile,
    hasLineOfSight,
  };
}
