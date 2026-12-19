# Top-Down Crime City

A playable top-down 2D crime sandbox game built with TypeScript (strict mode), Phaser 3, Tiled JSON maps, and Vite. Runs in desktop and mobile browsers without GPU requirements.

## Setup & Commands

```bash
npm install
npm run dev
```

Open `http://127.0.0.1:4173` in a modern browser.

### Scripts
- `npm run dev` — Start Vite development server on port `4173`
- `npm run build` — Run `tsc --noEmit` and build the production bundle (`dist/`, ~1.97 MB total)
- `npm run preview` — Preview the production build locally
- `npm test` — Run all Vitest unit and integration tests
- `npm run test:e2e` — Build and run Playwright end-to-end tests (desktop & mobile)
- `npm run lint` — Run ESLint across `src` and `tests`
- `npm run format` / `npm run format:check` — Format or verify formatting with Prettier
- `npm run generate:assets` — Regenerate `assets/` pixel sprites, tileset, WAV audio, and `maps/` Tiled JSON maps

## Controls

| Action | Keyboard / Mouse | Touch |
|---|---|---|
| Move / Steer | `WASD` or Arrow Keys | Left virtual joystick |
| Sprint | `Shift` | Double-tap virtual joystick |
| Attack / Shoot / Handbrake | `Space` or Left Mouse (aim with mouse) | Right-side `FIRE` button |
| Switch Weapon | `Q` or Mouse Wheel | `WPN` button |
| Enter / Exit Vehicle & Interact | `E` | `CAR / E` button |
| Reload / Use Medkit | `R` (Reload) / `H` (Medkit) | — |
| Contacts & Missions | `J` | HUD `Missions (J)` button |
| Pause Menu | `Escape` | HUD `Pause (Esc)` button |
| Minimap Zoom | `M` or Mouse Wheel over Minimap | Pinch zoom on Minimap |
| Debug Profiler Overlay | `F3` | — |

## Features

- **208×208 Chunk-Streamed City:** 4 districts (*Downtown*, *Residential*, *Industrial*, *Harbor*) built in Tiled JSON (`maps/city.json`) and streamed in 16×16 tile chunks (`ChunkStreamer` + pooled tilemap slots).
- **Day/Night Cycle & Weather:** 12-minute real-time 24-hour cycle with full-screen tinting, up to 40 additive night radial lights (street lamps + headlights), -30% night detection range, and pooled rain weather (<= 300 particles) that reduces vehicle traction/top speed.
- **Vehicles & Garage:** 8 vehicle specs (`compact`, `sedan`, `sports`, `van`, `motorcycle`, plus NPC-only `cruiser`, `swat_van`, `helicopter`) with arcade driving physics, drift, wall/pedestrian/vehicle damage, 0 HP engine disable + smoke, car theft civilian reactions, and 3-slot lockup garages.
- **Combat & Weapons:** 5 data-driven weapon slots (`melee`, `pistol`, `smg`, `shotgun`, `throwable` grenades) + medkits, pooled projectiles, muzzle flashes, and camera screen shake.
- **Wanted System & Police AI:** 0–5 wanted stars triggered only when witnessed within 10 tiles (7 at night) with unobstructed line of sight; finite-state police AI (`patrol`, `search`, `pursue`, `return`), 90° FOV cone, cruisers, roadblocks (3+ stars), tracking helicopter + tire-puncturing spike strips (4+ stars), heavy SWAT units/vans (5 stars), out-of-sight star decay, and hospital/precinct arrest respawns.
- **Economy & 8 Missions:** Data-driven shops (`shop_weapons`, `shop_clothing`, `shop_repair`), Chop Shop car sales, Courier & Taxi side jobs, 0–100 reputation unlocks, and 8 multi-step missions across all districts with timers, waypoint markers, and retry support.
- **Full HUD, Audio, Save & Mobile Support:** Top/corner HUD with rotatable 160×160 minimap, Main/Pause/Settings/Credits menus, key rebinding, colorblind wanted star indicator, text scaling, autoplay-compliant WebAudio SFX & district ambient tracks, versioned `localStorage` saves (`v1 -> v2` migration + 5-min/mission/garage autosaves), and auto-switching touch controls.

## Known Issues & Verification Notes

- **Cross-browser verification:** Automated E2E tests ran in Chromium (Playwright Desktop Chrome and emulated 360×780 mobile touch viewport). Firefox and Safari were not directly executed in this automated Windows environment; the codebase avoids browser-specific APIs and sticks to standard Phaser 3, Web Audio, Canvas 2D, and `localStorage`.
- **On-device mobile testing:** Touch controls and responsive 360×780 portrait / 1280×720 landscape layouts were verified via Playwright device emulation rather than physical Android hardware.
- **Map generation:** City blocks follow a regular 16-tile arterial grid for clean chunk alignment and guaranteed pathability.

## Asset Credits

All pixel tilesets (`assets/tiles/city_tileset.png`), packed sprite atlas (`assets/sprites/atlas.png`), synthesized WAV sound effects (`assets/audio/*.wav`), and Tiled JSON maps (`maps/test_map.json`, `maps/city.json`) are original project assets generated under CC0 1.0 Universal by `scripts/generate-assets.mjs`. See [ASSETS.md](./ASSETS.md) for the complete asset inventory.

## Changelog

### Milestone 7: Polish, Mobile, Performance, and Docs
- Added `TouchControls` (left virtual joystick with double-tap sprint, FIRE/WPN/CAR buttons) that auto-activates on touch devices and hides on keyboard input, plus pinch-zoom on the minimap.
- Added `WeatherSystem` and pooled `WeatherRenderer` (300-particle cap, slight vehicle slowdown in rain).
- Tuned responsive CSS layouts for 360×780 portrait and 1280×720 landscape viewports.
- Added full acceptance E2E flow (`tests/e2e/mobile_and_gameplay.spec.ts`), measured runtime performance (`0.65 ms` sim time, `29` draw calls, `1.97 MB` dist bundle), and authored `PERFORMANCE.md` and final `README.md`.

### Milestone 6: UI, Audio, and Save
- Built full HUD (`GameHud`), rotatable/zoomable 160×160 `Minimap`, `MenuController` (Main, Pause, Settings with volume/shake/colorblind/scale/key rebinding, Credits), `AudioSystem` + `PhaserAudioAdapter`, and versioned `SaveManager` (`v1 -> v2` migration + autosave).

### Milestone 5: Economy and Missions
- Added `EconomySystem`, `PickupSystem`, `data/shops.json`, `MissionRunner` FSM, 8 missions in `data/missions.json`, `ShopContactPanel`, mission HUD, and off-screen waypoint arrow.

### Milestone 4: Wanted System and Police
- Implemented witness-based `WantedSystem`, `PoliceSystem` (patrol/search/pursue/return FSM, 90° FOV cone, cruisers, roadblocks, helicopter, spike strips, SWAT), and arrest/hospital respawn.

### Milestone 3: Vehicles and Combat
- Added `data/vehicles.json`, `data/weapons.json`, `VehicleSystem` (enter/exit `E`, arcade driving/drift/collisions, 3-slot garage), and `CombatSystem` (melee, ranged projectiles, throwables, medkits).

### Milestone 2: World and Civilians
- Added 208×208 4-district city Tiled map (`maps/city.json`), `ChunkStreamer`, pooled tilemap chunk rendering, 200-node A* `Pathfinding`, `PedestrianSystem`, `TrafficSystem`, `TrafficLightSystem`, and `DayNightSystem` with up to 40 night lights.

### Milestone 1: Foundation
- Set up TypeScript strict project, Phaser 3 + Vite, fixed 60 Hz loop, `EventBus`, `InputManager`, `Profiler` (`F3` overlay), `maps/test_map.json`, and player movement with axis-separated AABB wall sliding.
