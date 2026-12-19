# Top-Down Crime City

A playable top-down 2D crime sandbox game built with TypeScript (strict mode), Phaser 3, Tiled JSON maps, and Vite.

## Changelog

### Milestone 6: UI, Audio, and Save
- Built full HUD (`GameHud`) with top-left HP/Stamina/Medkits, top-center Wanted Stars (with colorblind mode) and Mission Objective, top-right Cash/Clock/Day, bottom-right Weapon/Ammo/Vehicle speed, and bottom-left rotatable/zoomable 160×160 `Minimap` (`M`).
- Added `MenuController`: Main Menu (`New Game`, `Continue`, `Settings`, `Credits`), Pause Menu (`Escape`), Settings screen (Master/Music/SFX sliders, Screen Shake, Colorblind Wanted toggle, UI Text Scale, and live Key Rebinding).
- Implemented `AudioSystem` + `PhaserAudioAdapter` honoring browser autoplay policy, playing surface-pitched footsteps, gunshots, speed-pitched car engine loops, proximity sirens, district ambient music, UI clicks, and mission stingers.
- Implemented `SaveManager` and versioned `SaveSchema` (`v1 -> v2` migration, manual save, mission/garage/5-minute autosave, and corrupt-save recovery).

### Milestone 5: Economy and Missions
- Added `data/shops.json` (Ammu-Nation weapons/ammo/medkits, SubUrban Threads outfits, Pay & Spray repair/respray) and `EconomySystem` (cash, 0–100 reputation, district/vehicle unlock progression, Chop Shop vehicle sales, Courier & Taxi side jobs).
- Added `PickupSystem` (pooled cash, medkit, ammo, and weapon drops).
- Added `MissionRunner` FSM and `data/missions.json` with 8 missions across 4 districts covering `goToLocation`, `pickUpItem`, `driveVehicleTo`, `deliverItem`, `eliminateTarget`, `escapeWantedLevel`, `survive`, and `takePhoto` (plus timers, fail reasons, and retry).
- Added `ShopContactPanel`, mission objective HUD, off-screen directional waypoint arrow, and facility context prompts (`[E]` / `[J]`).

### Milestone 4: Wanted System and Police
- Implemented data-driven `WantedSystem` (`data/balance.json`): 0–5 stars triggered only when crimes are witnessed within 10 tiles (7 tiles at night) with unobstructed wall line of sight, out-of-sight star decay (`20s + 10s * (stars - 1)`), and arrest/hospital respawn with fines and 50% cash penalty.
- Implemented `PoliceSystem`: pooled officers (max 20) with `patrol`, `search`, `pursue`, and `return` FSM states, 90° FOV cone + wall raycast LOS, star-tiered police cruisers, intersection roadblocks (3+ stars), overhead tracking helicopter + tire-puncturing spike strips (4+ stars), and heavy-armor SWAT units + SWAT vans (5 stars).
- Added unit tests for wanted/police logic and an integration test verifying officer crime-witnessing escalation.

### Milestone 3: Vehicles and Combat
- Added `data/vehicles.json` (compact, sedan, sports, van, motorcycle, police cruiser, SWAT van, helicopter) and `data/weapons.json` (melee, pistol, SMG, shotgun, throwable).
- Implemented `VehicleSystem`: enter/exit with `E` within 1.5 tiles, safe vs high-speed exit damage (> 5 km/h), arcade throttle/steering/speed-turn/drift/braking physics, vehicle/wall/pedestrian collisions, 0 HP smoke & disabled engine, car-theft civilian chase/flee reactions, and 3-slot `GarageStorage`.
- Implemented `CombatSystem`: melee arc hitbox + cooldown, pooled ranged projectiles with spread/travel-time/mag/reload, throwable explosions, muzzle flash and smoke particle FX, and medkit healing (`H`).

### Milestone 2: World and Civilians
- Generated 208×208 (13×13 chunks of 16×16 tiles) 4-district city Tiled map (`maps/city.json`) with Downtown, Residential, Industrial, and Harbor (water, piers, cranes, bridges).
- Added `ChunkStreamer` and pooled chunk tilemap rendering (`WorldRenderer`) so only visible + adjacent chunks are rendered.
- Implemented grid A* `Pathfinding` (200-node cap, cached until target moves > 3 tiles), `PedestrianSystem` (pooled up to 120, sidewalk waypoints, crosswalk waiting, flee states), and `TrafficSystem` (pooled up to 40, lane navigation, traffic light compliance, 2-tile following distance).
- Added `TrafficLightSystem` (8s green / 2s yellow / 8s red cycle) and `DayNightSystem` (12 real min = 24 in-game hours, full-screen tint overlay, up to 40 pooled additive radial night lights, -30% night visibility).

### Milestone 1: Foundation
- Initialized TypeScript strict-mode project with Vite, Phaser 3, Vitest, Playwright, ESLint, and Prettier.
- Created deterministic asset and Tiled map generator (`scripts/generate-assets.mjs`) producing a 32×32 pixel tileset, 512×512 sprite atlas, WAV sound effects, and `maps/test_map.json`.
- Implemented fixed-timestep 60 Hz simulation loop (`FixedLoop`), typed `EventBus`, unified `InputManager`, `Profiler`, and `F3` debug overlay.
- Implemented player 8-directional movement with smooth acceleration/deceleration, sprint stamina drain/regen, and axis-separated AABB tilemap collision sliding.
- Added unit tests (Vitest) and browser E2E smoke test (Playwright).

## Setup & Commands

```bash
npm install
npm run dev
```

- `npm test` — Run unit and integration tests (Vitest)
- `npm run test:e2e` — Run Playwright end-to-end smoke test
- `npm run lint` — Run ESLint across `src` and `tests`
- `npm run build` — Typecheck (`tsc --noEmit`) and build production bundle to `dist/`

## Controls (Milestone 1)

| Action | Key |
|---|---|
| Move (8-directional) | `WASD` or Arrow Keys |
| Sprint | `Shift` |
| Pause | `Escape` |
| Debug Profiler Overlay | `F3` |
