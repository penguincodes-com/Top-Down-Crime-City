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

## Milestone 2: World and Civilians
- [ ] Move across district borders (Downtown -> Residential -> Industrial -> Harbor) and confirm `F3` debug overlay district label updates and chunks stream smoothly without stutter.
- [ ] Visit Harbor SE bay: confirm water blocks walking, piers and bridges are walkable across water, and shoreline has no boats.
- [ ] Observe pedestrians walking on sidewalks and waiting at crosswalks when perpendicular traffic lights are green/yellow.
- [ ] Observe NPC traffic cars staying in right-hand lanes, stopping at yellow/red traffic lights, and keeping a 2-tile gap behind stopped cars ahead.
- [ ] Advance time to night via `window.__GAME_DEBUG__.setTimeHours(23)` in console (or play through dusk): confirm full-screen night tint and radial street-lamp/headlight lights appear (<= 40 active lights in `F3`).

## Milestone 3: Vehicles and Combat
- [ ] Walk within 1.5 tiles of a parked or traffic car and press `E`: confirm you enter the car and nearby civilians react (yell/chase or flee).
- [ ] Drive with `WASD` (accelerate/steer/reverse) and `Space` (handbrake/drift): confirm sports cars drift more than vans and turning rate scales with speed.
- [ ] Exit with `E` while stopped (< 5 km/h): confirm no damage; exit at high speed (> 5 km/h) and confirm minor bailout damage & brief knockdown.
- [ ] Crash a car repeatedly until 0 HP: confirm smoke puffs emit and engine will not start.
- [ ] Hit pedestrians at speed: confirm they get knocked down and recover after ~3 seconds.
- [ ] Switch between Fists/Bat and 9mm Pistol (`Q` or mouse wheel), aim with mouse or facing, attack/shoot (`Space` or left click), reload (`R`), and heal with medkit (`H`).

## Milestone 4: Wanted System and Police
- [ ] Fire a pistol or steal a car with no witnesses within 10 tiles (or blocked by walls): confirm wanted stars do NOT rise.
- [ ] Commit a crime in view of a civilian or police officer within 10 tiles (7 tiles at night): confirm wanted stars increase and HUD shows stars.
- [ ] Escalate from 1 star to 5 stars: verify cruisers appear (2/4/6), roadblocks spawn at 3 stars, helicopter + spike strips appear at 4 stars, and SWAT vans + heavy armor officers + multiple roadblocks spawn at 5 stars.
- [ ] Drive over a spike strip: verify tires puncture (reduced speed and heavy drift).
- [ ] Break line of sight with all police and hide out of sight: verify wanted stars decay after 20s + 10s per extra star.
- [ ] Get knocked down or drop to 0 HP near pursuing officers: verify arrest fine + 50% cash loss, wanted cleared, and respawn at nearest hospital or precinct.

## Milestone 5: Economy and Missions
- [ ] Press `J` or click `Missions (J)`: verify all 8 missions appear with reputation prerequisites, side-job buttons (Courier Run & Taxi Fare), and failure retry if failed.
- [ ] Accept **Corner Pickup**, follow the on-screen waypoint arrow/marker, pick up the ledger before the timer hits 0, and return to Downtown Plaza: verify cash & reputation reward.
- [ ] Visit Ammu-Nation Downtown (`[E]` at shop door): buy SMG/Shotgun/Ammo/Medkit and verify HUD updates.
- [ ] Visit SubUrban Threads in Residential (`[E]`): buy an outfit and verify player tint & reputation boost.
- [ ] Drive a stolen vehicle to Industrial Docks Chop Shop (`[E]`): verify vehicle is sold for cash & reputation.
- [ ] Visit Downtown or Residential Lockup Garage (`[E]`): store up to 3 vehicles and retrieve one onto the garage pad.

## Milestone 6: UI, Audio, and Save
- [ ] Launch the game: verify Main Menu (`New Game`, `Continue` disabled when no save, `Settings`, `Credits`).
- [ ] Verify full HUD layout: HP & stamina bars top-left, wanted stars + mission text top-center, cash & clock/day top-right, rotatable 160×160 minimap bottom-left (zoom with `M`), weapon & ammo bottom-right.
- [ ] Open Settings: adjust Master/Music/SFX volume sliders, toggle Screen Shake, toggle Colorblind Wanted Indicator (verify `[HEAT X/5]` badge shows), change UI text scale, and rebind a key.
- [ ] Verify audio starts only after first click/key: hear surface-varied footsteps, gunshots, car engine pitch shifting with speed, nearby police sirens, and mission stingers.
- [ ] Press `Escape` -> `Save Game`, reload browser tab, and click `Continue`: verify position, cash, weapons, garage, reputation, and time of day restore cleanly.
- [ ] Corrupt `localStorage.topdown_crime_city_save_v1` manually in DevTools and click `Continue`: verify toast warning displays and game starts fresh without crashing.

## Milestone 7: Polish and Mobile
- [ ] Open Chrome DevTools Device Toolbar at `360 × 780` (portrait) and `1280 × 720` (landscape): confirm HUD bars, minimap, and weapon display stay inside viewport without overlap.
- [ ] Verify virtual left joystick (plus double-tap sprint) and right-side FIRE / WPN / CAR buttons appear on touch emulation and hide immediately when pressing any keyboard key.
- [ ] Pinch-zoom on the 160×160 minimap on touch or scroll wheel over it to adjust zoom cleanly.
- [ ] Trigger rain (`window.__GAME_DEBUG__.setWeather('rain')`): verify diagonal rain particles (<= 300) render and vehicle top speed drops slightly.
- [ ] Press `F3` during heavy police chase + rain + night lighting: verify frame time remains < 16 ms, draw calls < 150, and memory stays well under 300 MB.
- [ ] Cross-browser check in latest Chrome, Firefox, and Safari with zero console errors.

## 3D & Broad-World Upgrade
- [ ] Press `V` (or click `Cam (V)` in top-right HUD): cycle smoothly through `CHASE`, `LOW`, and `TACTICAL` 3D camera angles.
- [ ] Explore across the `512×512` map: check Downtown multi-story skyline & Grand Central Park, Residential gabled-roof houses, Industrial shipping containers, and Harbor bay cranes/piers/bridges.
- [ ] Drive fast down an avenue and watch the 3D camera pull back smoothly while distant chunks fade into sky fog without stuttering.
