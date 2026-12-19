import { CHUNK_PX } from "../utils/math.ts";

export interface ChunkCoord {
  cx: number;
  cy: number;
  key: string;
}

export interface ChunkDiff {
  loaded: ChunkCoord[];
  unloaded: ChunkCoord[];
  active: ChunkCoord[];
}

export function chunkKey(cx: number, cy: number): string {
  return `${cx},${cy}`;
}

/**
 * Streams 16x16 tile chunks in and out around the camera viewport + padding margin.
 */
export class ChunkStreamer {
  readonly chunksX: number;
  readonly chunksY: number;
  readonly paddingChunks: number;
  private readonly activeChunks = new Map<string, ChunkCoord>();

  constructor(
    widthTiles: number,
    heightTiles: number,
    chunkTiles = 16,
    paddingChunks = 1,
  ) {
    this.chunksX = Math.ceil(widthTiles / chunkTiles);
    this.chunksY = Math.ceil(heightTiles / chunkTiles);
    this.paddingChunks = paddingChunks;
  }

  update(
    viewX: number,
    viewY: number,
    viewWidth: number,
    viewHeight: number,
  ): ChunkDiff {
    const minCx = Math.max(
      0,
      Math.floor(viewX / CHUNK_PX) - this.paddingChunks,
    );
    const maxCx = Math.min(
      this.chunksX - 1,
      Math.floor((viewX + viewWidth) / CHUNK_PX) + this.paddingChunks,
    );
    const minCy = Math.max(
      0,
      Math.floor(viewY / CHUNK_PX) - this.paddingChunks,
    );
    const maxCy = Math.min(
      this.chunksY - 1,
      Math.floor((viewY + viewHeight) / CHUNK_PX) + this.paddingChunks,
    );

    const desiredKeys = new Set<string>();
    const loaded: ChunkCoord[] = [];
    const unloaded: ChunkCoord[] = [];

    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const key = chunkKey(cx, cy);
        desiredKeys.add(key);
        if (!this.activeChunks.has(key)) {
          const coord: ChunkCoord = { cx, cy, key };
          this.activeChunks.set(key, coord);
          loaded.push(coord);
        }
      }
    }

    for (const [key, coord] of this.activeChunks) {
      if (!desiredKeys.has(key)) {
        this.activeChunks.delete(key);
        unloaded.push(coord);
      }
    }

    return {
      loaded,
      unloaded,
      active: [...this.activeChunks.values()],
    };
  }

  getActiveChunks(): ChunkCoord[] {
    return [...this.activeChunks.values()];
  }

  isChunkActive(cx: number, cy: number): boolean {
    return this.activeChunks.has(chunkKey(cx, cy));
  }

  clear(): void {
    this.activeChunks.clear();
  }
}
