# Assets & Licenses

All visual, map, and audio assets in this repository are original project-generated pixel art and synthesized PCM audio created specifically for Top-Down Crime City by `scripts/generate-assets.mjs`.

| Asset Path | Type | Description | License | Author / Source |
|---|---|---|---|---|
| `assets/tiles/city_tileset.png` | Tileset (512×128, 32×32 tiles) | Roads, sidewalks, crosswalks, grass, water, piers, bridges, buildings, fences, trees, doors, props | CC0 1.0 Universal | Generated via `scripts/generate-assets.mjs` |
| `assets/sprites/atlas.png` & `atlas.json` | Sprite Atlas (512×512) | 4-direction animated character sheets (player, 3 civilians, police, SWAT), 8 vehicle types, radial night light sprite, pickups, projectiles, weather drops | CC0 1.0 Universal | Generated via `scripts/generate-assets.mjs` |
| `assets/audio/*.wav` | Sound Effects (PCM WAV, 22.05 kHz) | Footsteps, pistol, SMG, shotgun, melee, UI click, pickup, mission stingers, siren, engine loop | CC0 1.0 Universal | Synthesized via `scripts/generate-assets.mjs` |
| `maps/test_map.json` | Tiled Map JSON (48×48) | Milestone 1 test district with roads, alleys, park, water, bridge, and collision walls | CC0 1.0 Universal | Generated via `scripts/generate-assets.mjs` |
| `maps/city.json` | Tiled Map JSON (208×208) | Full 4-district city map (Downtown, Residential, Industrial, Harbor) split into 13×13 chunks of 16×16 tiles | CC0 1.0 Universal | Generated via `scripts/generate-assets.mjs` |
| `data/city_meta.json` | JSON Metadata | Building footprints/doors/roles, intersection coordinates, lamp posts, parked car spots | CC0 1.0 Universal | Generated via `scripts/generate-assets.mjs` |
