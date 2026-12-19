# Top-Down Crime City (3D Open World)

A fast, playable **3D elevated-view crime sandbox** built with **TypeScript (strict mode)**, **Three.js WebGL**, and **Vite**. Explore a **512 × 512 tile (1,024-chunk)** four-district city on foot or by vehicle while running smoothly at **60 FPS** on desktop and **30+ FPS** on mobile browsers.

---

## Quick Start

### Prerequisites
- **Node.js** 20+ and **npm** (verified with Node `v26.13.1` and npm `11.20.0`)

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

1. **Explore the Expansive 3D City:** Roam across a **512 × 512 tile (`16,384 × 16,384` unit)** open world spanning four distinct 3D districts — **Downtown** (multi-story skyscraper skyline & Grand Central Park), **Residential** (gabled houses & neighborhood parks), **Industrial** (warehouses & colorful shipping container yards), and **Harbor** (ocean bay, wooden piers, gantry cranes, and bridges).
2. **Switch Camera Views Anytime (`V`):** Cycle between **Chase** (elevated 3D follow cam that zooms out smoothly at high speed), **Low** (street-level action angle), and **Tactical** (high overhead view).
3. **Earn Cash & Reputation:**
   - Open **Contacts & Missions (`J`)** to play **8 multi-step story missions** or run timed **Courier** and **Taxi** side jobs.
   - Steal cars and deliver them to the **Docks Chop Shop** in Industrial for cash and reputation.
   - **Reputation (0–100)** unlocks advanced missions, vehicle tiers, and districts.
4. **Gear Up & Customize:**
   - **Ammu-Nation** (`shop_weapons`): buy Pistol, Micro SMG, Pump Shotgun, Frag Grenades, ammo, and medkits.
   - **SubUrban Threads** (`shop_clothing`): buy outfits that customize your character color and boost reputation.
   - **Pay & Spray** (`shop_repair`): repair damaged vehicles or respray to clear up to 2 wanted stars.
   - **Lockup Garages** (`garage`): store up to **3 vehicles** and retrieve them later.
5. **Evade the Police (0–5 Wanted Stars):**
   - Crimes escalate wanted stars only when **witnessed within 10 tiles** (shrinking to **7 tiles at night**) with unobstructed line of sight.
   - Police scale up to **roadblocks (3★)**, an **overhead tracking helicopter & tire-puncturing spike strips (4★)**, and **SWAT vans with heavy armor officers (5★)**.
   - Break line of sight (`20s` + `10s` per extra star) to lose heat, or respawn at the nearest hospital/precinct if busted.
6. **Save Anytime:** Autosaves trigger on mission completion, garage interaction, and every 5 minutes of play, plus manual saving from **Pause (`Escape`)**.

---

## Controls

Touch controls appear automatically on touch-capable devices and hide immediately when keyboard input is detected.

| Action | Desktop (Keyboard / Mouse) | Mobile (Touch) |
|---|---|---|
| Move / Steer | `WASD` or Arrow Keys | Left virtual joystick |
| Sprint | Hold `Shift` | Double-tap virtual joystick |
| Attack / Shoot / Handbrake | `Space` or Left Click (3D ground raycast aim) | `FIRE` button |
| Switch Weapon | `Q` or Mouse Wheel | `WPN` button |
| Enter / Exit Vehicle & Interact | `E` | `CAR / E` button |
| Cycle 3D Camera Angle | `V` | HUD `Cam (V)` button |
| Reload / Use Medkit | `R` (Reload) / `H` (Medkit) | — |
| Contacts & Missions | `J` | HUD `Missions (J)` button |
| Pause Menu | `Escape` | HUD `Pause (Esc)` button |
| Minimap Zoom | `M` or Mouse Wheel over Minimap | Pinch zoom on Minimap |
| Debug Profiler Overlay | `F3` | — |

---

## City Districts & Landmarks

| District | Quadrant | 3D Environment & Landmarks | Unlock Rep |
|---|---|---|---|
| **Downtown** | North-West | 5–14 story lit-window skyscrapers, Grand Central Park; *Ammu-Nation*, *Central Precinct*, *Mercy & Midtown Hospitals*, *Lockup Garage* | `0` |
| **Residential** | North-East | 1–2 story gabled-roof houses, tree parks; *SubUrban Threads*, *Residential Garage*, *Northside Clinic* | `0` |
| **Industrial** | South-West | Corrugated warehouses, stacked shipping containers, fences; *Docks Chop Shop*, *Pay & Spray*, *Southside Precinct* | `15` |
| **Harbor** | South-East | Harbor bay water, wooden piers, 6-story gantry cranes, bay bridges; *Harbor Auto Repair*, *Harbor Lockup Garage* | `35` |

---

## Architecture & Optimization

Simulation logic lives strictly in pure TypeScript modules and communicates through `EventBus` and plain state objects—completely decoupled from Three.js rendering:

```text
├── assets/          # Synthesized CC0 WAV sound effects & reference 2D sprite/tileset sheets
├── data/            # Data-driven JSON (balance, vehicles, weapons, shops, missions)
├── maps/            # Reference Tiled JSON maps
├── scripts/         # Asset generator (generate-assets.mjs) & E2E runner (run-e2e.mjs)
├── src/
│   ├── core/        # Three.js GameScene3D, GameBootstrap, FixedLoop (60 Hz), EventBus, InputManager, Profiler
│   ├── entities/    # Pure entity state definitions (Player, Pedestrian, Vehicle, Police, Projectile)
│   ├── missions/    # Mission types and finite-state MissionRunner
│   ├── render/      # Three.js 3D renderers (WorldRenderer3D, EntityRenderer3D, LightingWeatherRenderer3D, ProceduralTextures3D, WebAudioAdapter)
│   ├── save/        # localStorage persistence, schema versioning, v1 -> v2 migration
│   ├── systems/     # Pure simulation systems (movement, collision, A*, traffic, combat, wanted, police, economy, audio)
│   ├── ui/          # Responsive DOM HUD, rotatable canvas Minimap, menus, shops, touch controls, debug overlay
│   ├── utils/       # Math helpers, seeded Mulberry32 PRNG, ObjectPool, logger
│   └── world/       # 512x512 CityGenerator, WorldGrid, ChunkStreamer, WeatherSystem
└── tests/           # Vitest unit/integration tests, Playwright E2E tests, and MANUAL.md checklist
```

### How It Stays Fast in 3D
- **16×16 Chunk Streaming:** Out of `1,024` total chunks (`512 × 512` tiles), only ~`42` chunks around the camera live in GPU slots (`WorldRenderer3D`).
- **Global `InstancedMesh` Batching:** Buildings, roofs, trees, containers, cranes, lamps, traffic lights, 120 pedestrians, police, 40 vehicles, projectiles, smoke, pickups, night glow pools, and 300 rain streaks are rendered via pooled `InstancedMesh` draw calls—keeping total WebGL draw calls around **50** (including shadow map pass).
- **Dynamic Quality Scaling:** Device pixel ratio is capped at `1.5`, fog hides distant geometry seamlessly, and coarse-pointer mobile devices automatically skip real-time shadow maps.

---

## Scripts & Testing

| Command | Purpose |
|---|---|
| `npm run dev` | Start Vite dev server at `http://127.0.0.1:4173` |
| `npm run build` | Run TypeScript typecheck (`tsc --noEmit`) and build production bundle to `dist/` |
| `npm run preview` | Preview the built `dist/` bundle locally |
| `npm test` | Run all Vitest unit and integration tests (`35` tests across `7` suites) |
| `npm run test:e2e` | Build `dist/` and run Playwright E2E suites (desktop `1280×720` & mobile `360×780`) |
| `npm run lint` | Run ESLint across `src/` and `tests/` |
| `npm run format` / `npm run format:check` | Format or verify Prettier formatting |

---

## Measured Performance Snapshot

Measured in headless Chromium under night lighting and active rain (`120` pedestrians, `18` vehicles, `3` police, `15` additive night lights, `42` active chunks):

| Metric | Target | Measured |
|---|---|---|
| Frame Rate / Simulation CPU | 60 FPS (< 16 ms) | **60 FPS** (`16.66 ms` vsync, **`0.49 ms` sim CPU**) |
| WebGL Draw Calls | < 150 | **50 actual calls** |
| JS Heap Memory | < 300 MB | **11.8 MB** |
| Production Bundle (`dist/`) | < 8 MB | **~1.03 MB** (`695.28 kB` JS / `182.35 kB` gzipped) |

See [PERFORMANCE.md](./PERFORMANCE.md) for the full breakdown.

---

## Documentation & Credits

- **Design Decisions:** [DECISIONS.md](./DECISIONS.md)
- **Performance Report:** [PERFORMANCE.md](./PERFORMANCE.md)
- **Manual QA Checklist:** [tests/MANUAL.md](./tests/MANUAL.md)
- **Asset Credits:** All 3D procedural textures, geometry, WAV sound effects, and reference maps are CC0 1.0 Universal original project assets. See [ASSETS.md](./ASSETS.md).
