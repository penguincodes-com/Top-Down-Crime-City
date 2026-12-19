# Top-Down Crime City

A fast, playable **2D top-down crime sandbox** built with **TypeScript (strict mode)**, **Phaser 3**, **Tiled JSON** maps, and **Vite**. Designed to run smoothly in both desktop and mobile browsers with **no GPU requirement**, targeting 60 FPS on mid-range laptops and 30+ FPS on mid-range mobile devices.

---

## Quick Start

### Prerequisites
- **Node.js** 20+ and **npm** (tested with Node `v26.13.1` and npm `11.20.0`)

### Run Locally
```bash
npm install
npm run dev
```
Then open `http://127.0.0.1:4173` in your browser and click **New Game**.

### Production Build & Preview
```bash
npm run build
npm run preview
```

---

## How to Play

1. **Explore the City:** Roam freely across four connected districts — **Downtown**, **Residential**, **Industrial**, and **Harbor** — on foot or by stealing vehicles.
2. **Earn Cash & Reputation:**
   - Open **Contacts & Missions (`J`)** to accept any of the **8 story missions** or launch quick **Courier** and **Taxi** side jobs.
   - Steal cars and deliver them to the **Docks Chop Shop** in Industrial for cash and reputation.
   - Higher **Reputation (0–100)** unlocks advanced missions, vehicles, and districts.
3. **Gear Up & Customize:**
   - Visit **Ammu-Nation** (`shop_weapons`) for pistols, SMGs, shotguns, grenades, ammo, and medkits.
   - Visit **SubUrban Threads** (`shop_clothing`) for outfits that also boost reputation.
   - Pull into **Pay & Spray** (`shop_repair`) to repair damage or respray your car to shake up to 2 wanted stars.
   - Store up to **3 vehicles** in your **Lockup Garages** (`garage`).
4. **Watch the Heat (0–5 Wanted Stars):**
   - Crimes only raise your wanted level if **witnessed within 10 tiles** (shrinking to **7 tiles at night**) with an unobstructed line of sight.
   - Police escalate from foot patrols and cruisers to **intersection roadblocks (3★)**, **overhead helicopters & tire-puncturing spike strips (4★)**, and **SWAT vans with heavy armor officers (5★)**.
   - Break police line of sight and stay hidden (`20s` + `10s` per extra star) to clear your wanted level, or respawn at the nearest hospital/precinct if busted (with a fine and 50% cash penalty).
5. **Save Anytime:** Progress autosaves on mission completion, garage use, and every 5 minutes of play, or manually via **Pause (`Escape`) → Save Game**.

---

## Controls

Touch controls appear automatically on touch-capable devices and hide immediately if keyboard input is detected.

| Action | Desktop (Keyboard / Mouse) | Mobile (Touch) |
|---|---|---|
| Move / Steer | `WASD` or Arrow Keys | Left virtual joystick |
| Sprint | Hold `Shift` | Double-tap virtual joystick |
| Attack / Shoot / Handbrake | `Space` or Left Click (aim with mouse) | `FIRE` button |
| Switch Weapon | `Q` or Mouse Wheel | `WPN` button |
| Enter / Exit Vehicle & Interact | `E` | `CAR / E` button |
| Reload Weapon | `R` | — |
| Use Medkit (+50 HP) | `H` | — |
| Contacts & Missions | `J` | HUD `Missions (J)` button |
| Pause Menu | `Escape` | HUD `Pause (Esc)` button |
| Minimap Zoom | `M` or Mouse Wheel over Minimap | Pinch zoom on Minimap |
| Debug Profiler Overlay | `F3` | — |

---

## City Districts & Landmarks

| District | Quadrant | Character & Key Landmarks | Unlock Rep |
|---|---|---|---|
| **Downtown** | North-West | Dense skyscrapers, heavy traffic & police; *Ammu-Nation*, *Central Precinct*, *Mercy Hospital*, *Lockup Garage* | `0` |
| **Residential** | North-East | Houses, neighborhood parks, quiet streets; *SubUrban Threads*, *Residential Garage* | `0` |
| **Industrial** | South-West | Warehouses, cargo yards, fenced depots; *Docks Chop Shop*, *Pay & Spray Industrial* | `15` |
| **Harbor** | South-East | Boat-free bay shoreline, wooden piers, cranes, walkable/driveable bridges; *Harbor Auto Repair* | `35` |

---

## Core Systems & Features

- **Chunk-Streamed Tiled World:** A `208 × 208` tile city (`32 × 32` px tiles) exported to Tiled JSON (`maps/city.json`) and streamed in `16 × 16` chunks (`ChunkStreamer`) using a fixed pool of Phaser tilemap slots.
- **Day/Night Cycle & Weather:** A full 24-hour cycle every 12 real minutes (`DayNightSystem`) with full-screen color tinting, up to 40 additive night radial lights, 30% reduced night visibility range, and pooled rain weather (`WeatherRenderer`, ≤300 particles) that slightly lowers vehicle speed.
- **Living Traffic & Pedestrians:** Object-pooled civilians (up to 120) walk sidewalks, wait at crosswalks, and flee gunfire or wanted players. Pooled traffic (up to 40) follows right-hand lanes, obeys `8s / 2s / 8s` traffic lights, maintains a 2-tile following distance, and slows near pedestrians or crashes.
- **Arcade Vehicles & Combat:** 8 data-driven vehicles (`compact`, `sedan`, `sports`, `van`, `motorcycle`, plus NPC-only `cruiser`, `swat_van`, and `helicopter`) with speed-scaled steering, drift, and 0 HP engine smoke. 5 weapon slots (`melee`, `pistol`, `smg`, `shotgun`, `throwable`) plus medkits.
- **Full HUD, Audio & Accessibility:** Health/stamina bars, wanted stars (with an optional high-contrast colorblind badge), rotatable `160 × 160` minimap, off-screen waypoint indicator, volume sliders, screen-shake toggle, UI text scaling, key rebinding, and autoplay-compliant Web Audio SFX & per-district ambient music.
- **Versioned Persistence:** `localStorage` saves (`v1 → v2` schema migration) with graceful recovery if save data is missing or corrupted.

---

## Project Architecture

Gameplay logic lives strictly in pure TypeScript modules and communicates via an `EventBus` and plain data state—never importing Phaser display objects inside `/src/systems`, `/src/entities`, `/src/missions`, `/src/save`, or `/src/utils`.

```text
├── assets/          # Generated CC0 pixel tileset, packed sprite atlas, and WAV SFX
├── data/            # Data-driven JSON configs (balance, vehicles, weapons, shops, missions, city_meta)
├── maps/            # Tiled JSON maps (test_map.json, city.json)
├── scripts/         # Asset/map generator (generate-assets.mjs) and E2E test runner (run-e2e.mjs)
├── src/
│   ├── core/        # Bootstrap, Phaser GameScene, FixedLoop (60 Hz), EventBus, InputManager, Profiler
│   ├── entities/    # Plain state definitions (Player, Pedestrian, Vehicle, Police, Projectile)
│   ├── missions/    # Mission schema types and finite-state MissionRunner
│   ├── render/      # Phaser-only rendering (chunks, entities, lights, weather, WebAudio adapter)
│   ├── save/        # localStorage persistence, schema versioning, v1 -> v2 migration
│   ├── systems/     # Pure simulation systems (movement, collision, A*, traffic, combat, wanted, police, economy)
│   ├── ui/          # Responsive DOM HUD, rotatable canvas Minimap, menus, shops, touch controls, debug overlay
│   ├── utils/       # Math helpers, seeded Mulberry32 PRNG, ObjectPool, logger
│   └── world/       # WorldGrid, ChunkStreamer, WeatherSystem, CityMeta types
└── tests/           # Vitest unit/integration tests, Playwright E2E tests, and MANUAL.md checklist
```

---

## Scripts & Testing

| Command | Purpose |
|---|---|
| `npm run dev` | Start Vite dev server at `http://127.0.0.1:4173` |
| `npm run build` | Run TypeScript typecheck (`tsc --noEmit`) and build production bundle to `dist/` |
| `npm run preview` | Serve the production `dist/` build locally |
| `npm test` | Run all Vitest unit and integration tests (`34` tests across `7` suites) |
| `npm run test:e2e` | Build `dist/` and run Playwright E2E suites (desktop `1280×720` & mobile `360×780`) |
| `npm run lint` | Run ESLint across `src/` and `tests/` |
| `npm run format` / `npm run format:check` | Format or verify Prettier style |
| `npm run generate:assets` | Regenerate all PNGs, WAVs, and Tiled JSON maps from `scripts/generate-assets.mjs` |

For manual QA scenarios across desktop and mobile viewports, see [tests/MANUAL.md](./tests/MANUAL.md).

---

## Performance Snapshot

Measured in headless Chromium during the E2E suite under night lighting and active rain (`120` pedestrians, `18` vehicles, `3` police, `12` additive lights):

| Metric | Target | Measured |
|---|---|---|
| Frame Rate / Simulation CPU | 60 FPS (< 16 ms) | **60 FPS** (`16.67 ms` vsync, **`0.49 ms` sim CPU**) |
| Draw Calls | < 150 | **~29 estimated** |
| JS Heap Memory | < 300 MB | **19.4 MB** |
| Production Bundle (`dist/`) | < 8 MB | **~1.97 MB** (`389.60 kB` gzipped JS) |

See [PERFORMANCE.md](./PERFORMANCE.md) for optimization details.

---

## Documentation & Credits

- **Design Decisions:** [DECISIONS.md](./DECISIONS.md)
- **Performance Report:** [PERFORMANCE.md](./PERFORMANCE.md)
- **Manual QA Checklist:** [tests/MANUAL.md](./tests/MANUAL.md)
- **Asset Credits:** All tilesets, character/vehicle sprite atlases, synthesized sound effects, and Tiled JSON maps are original **CC0 1.0 Universal** project assets generated deterministically by [scripts/generate-assets.mjs](./scripts/generate-assets.mjs). See [ASSETS.md](./ASSETS.md) for the full asset inventory.

---

## Known Limitations

- **Browser Coverage:** Automated E2E tests ran in Chromium (Desktop Chrome and emulated `360×780` touch viewport). Firefox and Safari were not executed in this automated Windows environment; the project uses standard Web APIs (Phaser 3, Canvas 2D, Web Audio, `localStorage`).
- **Physical Mobile Devices:** Mobile touch controls and responsive portrait/landscape scaling were verified via Playwright device emulation rather than physical Android hardware.
- **City Grid Layout:** Streets follow a uniform 16-tile arterial grid to align cleanly with `16×16` chunk streaming and guaranteed lane/sidewalk connectivity.

<details>
<summary><strong>Milestone Changelog (Milestones 1–7)</strong></summary>

- **Milestone 7 — Polish, Mobile & Docs:** Auto-switching virtual touch joystick (double-tap sprint) and action buttons, minimap pinch-zoom, pooled rain weather (≤300 particles), responsive `360×780` & `1280×720` layouts, `PERFORMANCE.md`, and final documentation.
- **Milestone 6 — HUD, Audio & Save:** Full HUD, rotatable/zoomable `160×160` minimap, Main/Pause/Settings/Credits menus, live key rebinding, colorblind wanted mode, Web Audio SFX & district music, and versioned `localStorage` saves (`v1 → v2` migration + autosave).
- **Milestone 5 — Economy & Missions:** `EconomySystem`, `PickupSystem`, `data/shops.json`, 8-mission FSM runner (`data/missions.json`), Courier/Taxi side jobs, shop/garage/mission panels, and off-screen waypoint arrow.
- **Milestone 4 — Wanted System & Police:** Witness-based `WantedSystem` (10-tile day / 7-tile night LOS detection), star decay, `PoliceSystem` FSM, 90° FOV cone, cruisers, roadblocks, overhead helicopter, spike strips, SWAT units, and hospital/precinct arrests.
- **Milestone 3 — Vehicles & Combat:** Arcade driving physics, drift, vehicle/wall/pedestrian collisions, 0 HP smoke, theft reactions, 3-slot garage storage, and 5 data-driven weapon slots + medkits.
- **Milestone 2 — World & Civilians:** `208×208` 4-district city map, `16×16` chunk streaming, 200-node A* pathfinding + cache, pooled pedestrians & traffic, `8s/2s/8s` traffic lights, and 12-minute day/night lighting.
- **Milestone 1 — Foundation:** Strict TypeScript + Phaser 3 + Vite setup, fixed 60 Hz loop, `EventBus`, `InputManager`, `F3` debug profiler, test map, player movement, and wall-sliding AABB collision.

</details>
