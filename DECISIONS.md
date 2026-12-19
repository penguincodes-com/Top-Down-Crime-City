# Architectural & Design Decisions

This log documents default decisions made throughout implementation so progress never stalls on ambiguities.

## Milestone 1: Foundation
1. **Engine & Renderer:** Phaser 3 (`Phaser.AUTO` with WebGL primary and Canvas2D fallback) configured at a 1280×720 base resolution using `Phaser.Scale.FIT` + `CENTER_BOTH` letterboxing so both desktop and mobile viewports maintain aspect ratio without GPU requirements.
2. **Strict Gameplay/Rendering Separation:** All simulation entities (`/src/entities`) and systems (`/src/systems`) use plain TypeScript data interfaces and communicate via `EventBus` (`/src/core/EventBus.ts`). Phaser imports are restricted to `/src/core/GameBootstrap.ts`, `/src/core/GameScene.ts`, and `/src/render/*`.
3. **HUD & Debug Overlay Strategy:** Text-heavy UI, HUD, and debug profiler overlay (`F3`) render in a lightweight DOM layer (`#ui-root`) over the canvas, ensuring sharp text scaling at any DPI (`--ui-scale`), accessibility, and zero extra Phaser WebGL draw calls.
4. **Assets & Tiled Maps:** Programmatic pixel-art PNG tileset (`/assets/tiles/city_tileset.png`), packed sprite atlas (`/assets/sprites/atlas.png` + `atlas.json`), WAV sound effects (`/assets/audio/*.wav`), and valid Tiled JSON maps (`/maps/test_map.json`) are generated deterministically by `scripts/generate-assets.mjs` under CC0/project-authored terms.
5. **Vite Root Asset Serving:** `/assets` and `/maps` live at the repository root as specified and are served/copied via a lightweight Vite plugin in `vite.config.ts` to keep zero duplicate files.
6. **Fixed Timestep:** Simulation runs at a fixed 60 Hz step (`FixedLoop`) with a 100 ms max frame delta clamp to guarantee deterministic physics and prevent tunneling on lag spikes.
