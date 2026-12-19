import Phaser from "phaser";
import type { TrafficLightSystem } from "../systems/TrafficLightSystem.ts";
import type { ChunkCoord } from "../world/ChunkStreamer.ts";
import type { TiledMapJson, WorldGrid } from "../world/WorldGrid.ts";
import {
  CHUNK_PX,
  CHUNK_TILES,
  TILE_SIZE,
  tileToWorldCenter,
} from "../utils/math.ts";

interface ChunkRenderSlot {
  chunkKey: string | null;
  map: Phaser.Tilemaps.Tilemap;
  groundLayer: Phaser.Tilemaps.TilemapLayer;
  wallLayer: Phaser.Tilemaps.TilemapLayer;
}

/**
 * Streams 16x16 chunk tilemaps using an object pool of Phaser Tilemap slots
 * so only visible and adjacent chunks exist in the scene display list.
 */
export class WorldRenderer {
  private readonly slots = new Map<string, ChunkRenderSlot>();
  private readonly freeSlots: ChunkRenderSlot[] = [];
  private readonly signalIndicators = new Map<
    string,
    Phaser.GameObjects.Rectangle
  >();
  private scene: Phaser.Scene | null = null;
  private tilesetKey = "";
  private worldGrid: WorldGrid | null = null;

  parseTiledMap(scene: Phaser.Scene, mapKey: string): TiledMapJson {
    const cached = scene.cache.tilemap.get(mapKey);
    if (!cached || !cached.data) {
      throw new Error(`Tilemap cache '${mapKey}' missing`);
    }
    return cached.data as TiledMapJson;
  }

  initChunked(
    scene: Phaser.Scene,
    grid: WorldGrid,
    tilesetKey: string,
    initialSlots = 28,
  ): void {
    this.destroy();
    this.scene = scene;
    this.worldGrid = grid;
    this.tilesetKey = tilesetKey;

    for (let i = 0; i < initialSlots; i++) {
      this.freeSlots.push(this.createSlot());
    }
  }

  syncChunks(loaded: ChunkCoord[], unloaded: ChunkCoord[]): void {
    for (const coord of unloaded) {
      const slot = this.slots.get(coord.key);
      if (slot) {
        slot.chunkKey = null;
        slot.groundLayer.setVisible(false);
        slot.wallLayer.setVisible(false);
        this.slots.delete(coord.key);
        this.freeSlots.push(slot);
      }
    }

    for (const coord of loaded) {
      if (this.slots.has(coord.key)) continue;
      const slot = this.freeSlots.pop() ?? this.createSlot();
      this.populateSlot(slot, coord.cx, coord.cy, coord.key);
      this.slots.set(coord.key, slot);
    }
  }

  syncTrafficLights(
    trafficLights: TrafficLightSystem,
    camX: number,
    camY: number,
    camW: number,
    camH: number,
  ): void {
    if (!this.scene) return;
    const minX = camX - 96;
    const maxX = camX + camW + 96;
    const minY = camY - 96;
    const maxY = camY + camH + 96;

    for (const light of trafficLights.getAllLights()) {
      const wx = tileToWorldCenter(light.tx - 1);
      const wy = tileToWorldCenter(light.ty - 1);
      const visible = wx >= minX && wx <= maxX && wy >= minY && wy <= maxY;
      let rect = this.signalIndicators.get(light.id);

      if (!visible) {
        if (rect) rect.setVisible(false);
        continue;
      }

      if (!rect) {
        rect = this.scene.add.rectangle(wx, wy, 10, 10, 0x3ad65a).setDepth(6);
        this.signalIndicators.set(light.id, rect);
      }
      const color =
        light.nsColor === "green"
          ? 0x3ad65a
          : light.nsColor === "yellow"
            ? 0xf2c938
            : 0xe54646;
      rect.setFillStyle(color, 1);
      rect.setVisible(true);
    }
  }

  getActiveSlotCount(): number {
    return this.slots.size;
  }

  getDrawCallEstimate(): number {
    // 2 tilemap layers per active visible chunk (culled to ~12 visible chunks) + signals
    const visibleApprox = Math.min(this.slots.size, 12);
    return visibleApprox * 2 + 1;
  }

  destroy(): void {
    for (const slot of this.slots.values()) {
      slot.groundLayer.destroy();
      slot.wallLayer.destroy();
      slot.map.destroy();
    }
    for (const slot of this.freeSlots) {
      slot.groundLayer.destroy();
      slot.wallLayer.destroy();
      slot.map.destroy();
    }
    for (const rect of this.signalIndicators.values()) {
      rect.destroy();
    }
    this.slots.clear();
    this.freeSlots.length = 0;
    this.signalIndicators.clear();
    this.worldGrid = null;
    this.scene = null;
  }

  private createSlot(): ChunkRenderSlot {
    if (!this.scene) throw new Error("WorldRenderer not initialized");
    const map = this.scene.make.tilemap({
      tileWidth: TILE_SIZE,
      tileHeight: TILE_SIZE,
      width: CHUNK_TILES,
      height: CHUNK_TILES,
    });
    const tileset = map.addTilesetImage(
      "city_tileset",
      this.tilesetKey,
      32,
      32,
      0,
      0,
      1,
    );
    if (!tileset) {
      throw new Error(`Failed to bind tileset '${this.tilesetKey}'`);
    }
    const groundLayer = map.createBlankLayer(
      "ground",
      tileset,
      0,
      0,
      CHUNK_TILES,
      CHUNK_TILES,
    );
    const wallLayer = map.createBlankLayer(
      "walls",
      tileset,
      0,
      0,
      CHUNK_TILES,
      CHUNK_TILES,
    );
    if (!groundLayer || !wallLayer) {
      throw new Error("Failed to create chunk tilemap layers");
    }
    groundLayer.setDepth(0).setVisible(false);
    wallLayer.setDepth(2).setVisible(false);
    return { chunkKey: null, map, groundLayer, wallLayer };
  }

  private populateSlot(
    slot: ChunkRenderSlot,
    cx: number,
    cy: number,
    key: string,
  ): void {
    if (!this.worldGrid) return;
    const baseTx = cx * CHUNK_TILES;
    const baseTy = cy * CHUNK_TILES;
    const w = this.worldGrid.widthTiles;
    const h = this.worldGrid.heightTiles;

    for (let ly = 0; ly < CHUNK_TILES; ly++) {
      const ty = baseTy + ly;
      for (let lx = 0; lx < CHUNK_TILES; lx++) {
        const tx = baseTx + lx;
        if (tx < 0 || ty < 0 || tx >= w || ty >= h) {
          slot.groundLayer.putTileAt(-1, lx, ly, false);
          slot.wallLayer.putTileAt(-1, lx, ly, false);
          continue;
        }
        const idx = ty * w + tx;
        const g = this.worldGrid.ground[idx] ?? 0;
        const wall = this.worldGrid.walls[idx] ?? 0;
        slot.groundLayer.putTileAt(g > 0 ? g : -1, lx, ly, false);
        slot.wallLayer.putTileAt(wall > 0 ? wall : -1, lx, ly, false);
      }
    }

    const px = cx * CHUNK_PX;
    const py = cy * CHUNK_PX;
    slot.groundLayer.setPosition(px, py).setVisible(true);
    slot.wallLayer.setPosition(px, py).setVisible(true);
    slot.chunkKey = key;
  }
}
