import type { DistrictId } from "../entities/types.ts";

export type BuildingRole =
  | "shop_weapons"
  | "shop_clothing"
  | "shop_repair"
  | "garage"
  | "chop_shop"
  | "hospital"
  | "police_precinct"
  | "generic";

export interface BuildingInfo {
  id: string;
  district: DistrictId;
  footprint: { tx: number; ty: number; w: number; h: number };
  doorTile: { tx: number; ty: number };
  interiorFlag: boolean;
  role: BuildingRole;
  label: string;
}

export interface IntersectionMeta {
  id: string;
  tx: number;
  ty: number;
}

export interface LampMeta {
  tx: number;
  ty: number;
}

export interface ParkedSpotMeta {
  tx: number;
  ty: number;
  angle: number;
}

export interface CityMetadata {
  widthTiles: number;
  heightTiles: number;
  chunkTiles: number;
  spawnTile: { tx: number; ty: number };
  buildings: BuildingInfo[];
  intersections: IntersectionMeta[];
  lamps: LampMeta[];
  parkedSpots: ParkedSpotMeta[];
}
