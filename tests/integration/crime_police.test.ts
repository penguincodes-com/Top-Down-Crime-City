import { describe, expect, it } from "vitest";
import balanceData from "../../data/balance.json";
import { EventBus } from "../../src/core/EventBus.ts";
import type { InputSnapshot } from "../../src/core/InputManager.ts";
import { createInitialPlayerState } from "../../src/entities/PlayerState.ts";
import { CombatSystem } from "../../src/systems/CombatSystem.ts";
import { PedestrianSystem } from "../../src/systems/PedestrianSystem.ts";
import { PoliceSystem } from "../../src/systems/PoliceSystem.ts";
import { TrafficSystem } from "../../src/systems/TrafficSystem.ts";
import { WantedSystem } from "../../src/systems/WantedSystem.ts";
import { TILE_SIZE, tileToWorldCenter } from "../../src/utils/math.ts";
import { createWorldGrid } from "../../src/world/WorldGrid.ts";

function emptyInput(overrides: Partial<InputSnapshot> = {}): InputSnapshot {
  return {
    moveX: 0,
    moveY: 0,
    sprint: false,
    attackHeld: false,
    attackPressed: false,
    interactPressed: false,
    nextWeaponPressed: false,
    prevWeaponPressed: false,
    reloadPressed: false,
    useMedkitPressed: false,
    pausePressed: false,
    toggleDebugPressed: false,
    toggleMapZoomPressed: false,
    openMissionsPressed: false,
    cycleCameraPressed: false,
    wheelDeltaY: 0,
    pointerScreenX: 0,
    pointerScreenY: 0,
    pointerActive: false,
    usingTouch: false,
    ...overrides,
  };
}

describe("Integration: Police officer witnesses crime and escalates wanted level", () => {
  it("spawns a police officer, witnesses player firing pistol, increases wanted stars, and pursues player", () => {
    const w = 32;
    const h = 32;
    const ground = new Uint16Array(w * h).fill(2);
    const walls = new Uint16Array(w * h);
    const grid = createWorldGrid(w, h, ground, walls);

    const bus = new EventBus();
    const peds = new PedestrianSystem();
    const traffic = new TrafficSystem();
    const combat = new CombatSystem();
    const police = new PoliceSystem();
    const wanted = new WantedSystem(balanceData.wanted);

    const player = createInitialPlayerState(
      tileToWorldCenter(10),
      tileToWorldCenter(10),
    );
    player.activeWeaponIndex = 1; // pistol
    player.aimAngle = 0;

    // Spawn officer 5 tiles ahead facing toward the player (angle = PI)
    const officer = police.spawnFootOfficer(
      player.x + 5 * TILE_SIZE,
      player.y,
      "police",
    )!;
    officer.facingAngle = Math.PI;

    bus.on("crime:committed", (evt) => {
      if (!evt.perpetratorIsPlayer) return;
      wanted.reportCrime(
        evt.type,
        evt.x,
        evt.y,
        player,
        grid,
        peds.pool.active,
        police.officers.active,
        1.0,
        bus,
      );
    });

    // Player fires pistol in officer's 90-degree view cone
    combat.updatePlayerCombat(
      player,
      emptyInput({ attackPressed: true }),
      player.x + 120,
      player.y,
      peds,
      bus,
      police.getCombatTargets(),
      1 / 60,
    );

    expect(player.wantedStars).toBeGreaterThanOrEqual(1);

    // Step simulation; officer transitions into pursue state
    const res = police.update(
      1 / 60,
      grid,
      player,
      traffic,
      combat,
      [],
      1.0,
      player.x,
      player.y,
      1280,
      720,
      bus,
    );

    expect(res.spottedByPolice).toBe(true);
    expect(officer.aiState).toBe("pursue");
  });
});
