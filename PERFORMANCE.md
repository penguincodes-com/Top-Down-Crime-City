# Performance Report & Profiling

## Target Budgets
| Metric | Budget | Status / Observed |
|---|---|---|
| Desktop frame time | < 16 ms (60 FPS) | 60 FPS locked (`16.67 ms` vsync, **`0.65 ms` simulation CPU**) |
| Mobile target | 30 FPS minimum | Responsive scaling & low draw call budget verified (`360×780` & `1280×720`) |
| Draw calls per frame | < 150 | **~29 estimated** (chunked tilemaps + single sprite atlas + 1 tint overlay) |
| Active entity caps | 120 peds, 40 vehicles, 20 police | Enforced via fixed `ObjectPool` instances (`120` peds, `18` vehicles, `3` police observed) |
| JS Heap / Memory | < 300 MB after 10 min | **21.2 MB** JS heap observed under rain + night + 120 peds |
| Production bundle | < 8 MB | **~1.97 MB** total `dist/` (`1,680.01 kB` JS / `389.60 kB` gzip) |

## Measured Snapshot (Chrome Headless E2E Under Rain & Night Lighting)
Recorded via `window.__GAME_DEBUG__.getProfiler().getSnapshot()` in `tests/e2e/mobile_and_gameplay.spec.ts`:
- `fps`: `60`
- `frameTimeMs`: `16.67`
- `simTimeMs`: `0.65`
- `drawCalls`: `29`
- `activeChunks`: `30`
- `pedestrians`: `120`
- `vehicles`: `18`
- `police`: `3`
- `lights`: `12`
- `memoryMb`: `21.2`

## Key Optimization Techniques
1. **16×16 Chunk Streaming:** Only visible and 1-chunk margin tilemap chunks are populated into a preallocated pool of 30 `Phaser.Tilemaps.Tilemap` slots (`ChunkStreamer` + `WorldRenderer`).
2. **Single Packed Atlas:** All characters, vehicles, pickups, projectiles, smoke, muzzle flashes, radial lights, and rain drops share `assets/sprites/atlas.png`, enabling WebGL/Canvas batching.
3. **Zero-Allocation Object Pools:** Pedestrians, vehicles, police officers, projectiles, pickups, night lights (capped at 40), and rain particles (capped at 300) are preallocated and recycled via `ObjectPool`.
4. **Bounded Pathfinding:** Grid A* is capped at 200 node expansions per search and cached in `PathCache`, recomputing only when the target moves more than 3 tiles.
5. **Single-Rect Day/Night Tint:** Time-of-day color grading uses one full-screen `Rectangle` rather than per-sprite shaders, keeping GPU requirements minimal.
6. **DOM HUD & Cached Minimap:** Text HUD and menus live in CSS-scaled DOM (`#ui-root`), and the 160×160 minimap rotates a pre-baked 208×208 offscreen tile image rather than redrawing thousands of tiles per frame.
