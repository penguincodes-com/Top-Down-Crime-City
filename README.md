# Top-Down Crime City

A playable top-down 2D crime sandbox game built with TypeScript (strict mode), Phaser 3, Tiled JSON maps, and Vite.

## Changelog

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
