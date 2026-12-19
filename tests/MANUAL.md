# Manual Testing Checklist

## Milestone 1: Foundation
- [ ] Run `npm run dev` and open `http://127.0.0.1:4173` in Chrome/Firefox/Edge.
- [ ] Verify the game loads directly into the test map with the player sprite visible on the sidewalk.
- [ ] Verify 8-directional movement with `WASD` and arrow keys; confirm smooth acceleration and deceleration (~0.2 s).
- [ ] Hold `Shift` while moving: confirm player sprints faster and stamina decreases; release `Shift` or stop and verify stamina regenerates.
- [ ] Walk diagonally into a building wall or crate: confirm the player slides cleanly along the wall without getting stuck or clipping inside.
- [ ] Walk onto the harbor bridge in the bottom-right corner: confirm water blocks movement while the bridge is walkable.
- [ ] Press `F3`: verify the debug overlay toggles on/off showing FPS, frame time, simulation time, draw calls, player tile coordinates, and memory estimate.
- [ ] Press `Escape`: verify simulation pauses/resumes cleanly.
- [ ] Resize the browser window: confirm the canvas scales cleanly with aspect ratio preserved and letterboxing.
