# Performance Report & Profiling

## Target Budgets
| Metric | Budget | Status / Observed |
|---|---|---|
| Desktop frame time | < 16 ms (60 FPS) | **60 FPS locked** (`16.66 ms` vsync, **`0.49 ms` simulation CPU**) |
| Mobile target | 30 FPS minimum | Coarse-pointer devices cap DPR ≤ 1.5 and disable expensive shadow maps |
| Draw calls per frame | < 150 | **50 actual WebGL calls** (`renderer.info.render.calls`, including shadow pass) |
| Active entity caps | 120 peds, 40 vehicles, 20 police | Enforced via fixed `ObjectPool` + `InstancedMesh` batches |
| JS Heap / Memory | < 300 MB after 10 min | **11.8 MB** JS heap observed under rain + night + 120 peds |
| Production bundle | < 8 MB | **~1.03 MB** total `dist/` (`695.28 kB` JS / `182.35 kB` gzip) |

## Measured Snapshot (Chrome Headless E2E Under Rain & Night Lighting)
Recorded via `window.__GAME_DEBUG__.getProfiler().getSnapshot()` in [tests/e2e/mobile_and_gameplay.spec.ts](./tests/e2e/mobile_and_gameplay.spec.ts):
- `fps`: `60`
- `frameTimeMs`: `16.66`
- `simTimeMs`: `0.49`
- `drawCalls`: `50` (live Three.js `renderer.info.render.calls`)
- `activeChunks`: `42` (out of `1,024` total chunks across the `512 × 512` city)
- `pedestrians`: `120`
- `vehicles`: `18`
- `police`: `3`
- `lights`: `15`
- `memoryMb`: `11.8`

## Key 3D Optimization Techniques
1. **16×16 Chunk Streaming (`512 × 512` City):** Only visible + 1-chunk margin terrain chunks (~`42` of `1,024` chunks) exist in GPU memory via preallocated `WorldRenderer3D` ground slots.
2. **Global `InstancedMesh` Batching:** Thousands of multi-story skyscrapers, gabled houses, trees, shipping containers, cranes, street lamps, and traffic signals render in ~9 instanced draw calls and rebuild matrices **only when chunks stream in or out**.
3. **Instanced Dynamic Entities:** Up to `150` animated 3D characters (pedestrians & police), `45` 3D vehicles, `64` projectiles, `96` smoke puffs, `48` rotating pickups, `300` rain streaks, and `40` additive night glows render via pooled `InstancedMesh` buffers with zero per-frame allocations.
4. **Shadow & Fog Culling:** Distance `THREE.Fog` blends distant geometry smoothly into the sky color, directional shadow maps target only a tight `56×56` tile box around the player, and coarse-pointer mobile devices automatically skip real-time shadows for consistent frame pacing.
5. **Bounded Pathfinding & Cached Minimap:** Grid A* is capped at 200 node expansions (`PathCache` recomputing only when target moves > 3 tiles), and the 160×160 minimap rotates a pre-baked offscreen tile canvas rather than redrawing individual tiles.
