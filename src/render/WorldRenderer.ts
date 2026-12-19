import Phaser from "phaser";
import type { TiledMapJson } from "../world/WorldGrid.ts";

export class WorldRenderer {
  private map: Phaser.Tilemaps.Tilemap | null = null;
  private groundLayer: Phaser.Tilemaps.TilemapLayer | null = null;
  private wallLayer: Phaser.Tilemaps.TilemapLayer | null = null;

  buildFromTiledMap(
    scene: Phaser.Scene,
    mapKey: string,
    tilesetKey: string,
  ): TiledMapJson {
    const map = scene.make.tilemap({ key: mapKey });
    const tileset = map.addTilesetImage(
      "city_tileset",
      tilesetKey,
      32,
      32,
      0,
      0,
    );
    if (!tileset) {
      throw new Error(
        `Failed to load tileset '${tilesetKey}' into map '${mapKey}'`,
      );
    }

    this.map = map;
    this.groundLayer = map.createLayer("ground", tileset, 0, 0);
    this.wallLayer = map.createLayer("walls", tileset, 0, 0);
    this.groundLayer?.setDepth(0);
    this.wallLayer?.setDepth(2);

    const cached = scene.cache.tilemap.get(mapKey);
    if (!cached || !cached.data) {
      throw new Error(`Tilemap cache '${mapKey}' missing`);
    }
    return cached.data as TiledMapJson;
  }

  getDrawCallEstimate(): number {
    let count = 0;
    if (this.groundLayer?.visible) count++;
    if (this.wallLayer?.visible) count++;
    return count;
  }

  destroy(): void {
    this.groundLayer?.destroy();
    this.wallLayer?.destroy();
    this.map?.destroy();
    this.groundLayer = null;
    this.wallLayer = null;
    this.map = null;
  }
}
