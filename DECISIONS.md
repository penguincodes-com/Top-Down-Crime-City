# Architectural & Design Decisions

This log documents default decisions made throughout implementation so progress never stalls on ambiguities.

## Milestone 1: Foundation
1. **Engine & Renderer:** Phaser 3 (`Phaser.AUTO` with WebGL primary and Canvas2D fallback) configured at a 1280×720 base resolution using `Phaser.Scale.FIT` + `CENTER_BOTH` letterboxing so both desktop and mobile viewports maintain aspect ratio without GPU requirements.
2. **Strict Gameplay/Rendering Separation:** All simulation entities (`/src/entities`) and systems (`/src/systems`) use plain TypeScript data interfaces and communicate via `EventBus` (`/src/core/EventBus.ts`). Phaser imports are restricted to `/src/core/GameBootstrap.ts`, `/src/core/GameScene.ts`, and `/src/render/*`.
3. **HUD & Debug Overlay Strategy:** Text-heavy UI, HUD, and debug profiler overlay (`F3`) render in a lightweight DOM layer (`#ui-root`) over the canvas, ensuring sharp text scaling at any DPI (`--ui-scale`), accessibility, and zero extra Phaser WebGL draw calls.
4. **Assets & Tiled Maps:** Programmatic pixel-art PNG tileset (`/assets/tiles/city_tileset.png`), packed sprite atlas (`/assets/sprites/atlas.png` + `atlas.json`), WAV sound effects (`/assets/audio/*.wav`), and valid Tiled JSON maps (`/maps/test_map.json`) are generated deterministically by `scripts/generate-assets.mjs` under CC0/project-authored terms.
5. **Vite Root Asset Serving:** `/assets` and `/maps` live at the repository root as specified and are served/copied via a lightweight Vite plugin in `vite.config.ts` to keep zero duplicate files.
6. **Fixed Timestep:** Simulation runs at a fixed 60 Hz step (`FixedLoop`) with a 100 ms max frame delta clamp to guarantee deterministic physics and prevent tunneling on lag spikes.

## Milestone 2: World and Civilians
7. **208×208 City Grid (13×13 Chunks):** Rather than 200×200 (12.5 chunks), the city uses 208×208 tiles so every 16×16 chunk aligns symmetrically across 4 districts (Downtown NW, Residential NE, Industrial SW, Harbor SE) with 2-lane right-hand arterial roads centered on `local 7..8` of each chunk.
8. **Chunk Streaming Pool:** `WorldRenderer` allocates a fixed pool of 16×16 `Phaser.Tilemaps.Tilemap` slots (~30 slots) and swaps chunk data via `putTileAt` as `ChunkStreamer` updates active chunks around the camera, avoiding per-frame allocations and keeping draw calls low.
9. **Traffic Signal Cycle:** Intersections alternate North-South and East-West using an 18-second cycle (`8s green / 2s yellow / 8s red` for NS, while EW receives green/yellow safely during NS red) staggered across adjacent intersections.
10. **Night Lighting Compatibility:** Day/night overlay uses a single full-screen `Rectangle` tint plus a pool of up to 40 additive `light_radial` sprites (`BlendModes.ADD`), ensuring identical rendering in both WebGL and Canvas2D modes without GPU shader requirements.

## Milestone 3: Vehicles and Combat
11. **Disambiguated Interact vs Weapon Switch Keys:** The brief's table lists `E` for both entering/exiting vehicles and weapon cycling (`Q and E or mouse wheel`). To avoid unintentionally exiting a moving car while switching guns or missing a steal prompt, `E` is dedicated to context interact (enter/exit vehicle, doors, shops), while `Q` and the mouse wheel cycle weapons (`R` reloads, `H` uses a medkit).
12. **Arcade Vehicle Hull Collision:** Player-driven vehicles resolve tilemap collision against a compact circular/square hull (`0.48 * min(width, height)`) so vehicles never snag on tile corners while turning, with momentum-scaled drift blending controlled by `driftFactor` in `data/vehicles.json`.

## Milestone 4: Wanted System and Police
13. **Wanted Cooldown Formula:** Out-of-sight decay resets whenever any officer, cruiser, or helicopter sees the player; each star decrements after `20 + 10 * (stars - 1)` consecutive seconds out of police sight.
14. **Arrest & Hospital Respawn:** Upon arrest (0 HP or knocked down/cornered by police while wanted), `wantedStars * $150` fine is deducted first, remaining cash is halved (50%), wanted level clears, and the player respawns at the nearest hospital or police precinct door.

## Milestone 5: Economy and Missions
15. **Reputation-Driven Unlocks:** Reputation (`0..100`) gates contacts/missions (`m1`..`m8`) as well as district unlocks (`downtown`/`residential` at 0, `industrial` at 15, `harbor` at 35) and vehicle tiers, without blocking free-roam exploration with artificial barriers.
16. **Facility Interaction Context Priority:** Pressing `E` near a drive-in facility (`shop_repair`, `garage`, `chop_shop`) while driving activates that facility instead of exiting the vehicle; on foot near a shop door (`shop_weapons`, `shop_clothing`), `E` opens the shop panel. `J` toggles the Contacts & Missions modal.

## Milestone 6: UI, Audio, and Save
17. **Save Versioning & Migration:** Saves persist under `topdown_crime_city_save_v1` at `schemaVersion: 2`, with an explicit `v1 -> v2` migrator in `SaveSchema.ts` and separate settings storage under `topdown_crime_city_settings_v1` so volume, accessibility, and key bindings persist independently of active saves.
18. **Browser Autoplay-Compliant Audio:** Web Audio and district ambient synth loops stay silent until the first user `pointerdown` or `keydown` unlocks the audio context, using preloaded WAV files + `AudioAdapter` decoupling so systems remain unit-testable in Node.

## Milestone 7: Polish and Mobile
19. **Rain Particle Cap & Atlas Batching:** Weather rain streaks reuse the `rain_drop` frame inside `atlas.png` via a 300-sprite pool (`WeatherRenderer`), ensuring rain renders in the same texture batch without per-frame emitter allocations.
20. **Touch/Keyboard Auto-Switching:** `TouchControls` activates automatically on coarse-pointer / touch devices or `touchstart` events, hides automatically whenever a keyboard `keydown` occurs, and suppresses itself whenever menus or shop modals are open.

## 3D & Broad-World Upgrade
21. **Three.js Instanced 3D Renderer:** Replaced the 2D Phaser renderer with a Three.js WebGL renderer (`WorldRenderer3D`, `EntityRenderer3D`, `LightingWeatherRenderer3D`, `WebAudioAdapter`) while keeping 100% of pure TypeScript simulation, tests, HUD, audio, and saves intact. Static buildings, gabled roofs, trees, containers, cranes, lamps, traffic lights, pedestrians, police, vehicles, projectiles, pickups, night glows, and rain streaks render via `InstancedMesh` batches to keep draw calls low.
22. **512×512 Open-World City (1,024 Chunks):** Expanded the city from `208×208` to `512×512` tiles (`32×32` chunks of `16×16` tiles = `16,384×16,384` px) generated deterministically at startup in `CityGenerator.ts` with multi-story building heights (`Uint8Array`), Central Park, container yards, and Harbor bridges/piers.
23. **3D Camera Presets & Ground Raycast Aim:** Added `V` camera cycling (`chase`, `low`, `tactical`) with speed-adaptive pull-back and horizontal plane raycasting for accurate mouse shooting in perspective 3D.
