import { describe, expect, it } from "vitest";
import { EventBus } from "../../src/core/EventBus.ts";
import { FixedLoop } from "../../src/core/FixedLoop.ts";
import type { InputSnapshot } from "../../src/core/InputManager.ts";
import { createInitialPlayerState } from "../../src/entities/PlayerState.ts";
import { updatePlayerOnFoot } from "../../src/systems/MovementSystem.ts";
import { TILE_SIZE } from "../../src/utils/math.ts";
import { ObjectPool } from "../../src/utils/pool.ts";
import { SeededRandom } from "../../src/utils/random.ts";
import { createWorldGrid } from "../../src/world/WorldGrid.ts";
import balanceData from "../../data/balance.json";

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

describe("Foundation utilities and core", () => {
  it("produces deterministic sequences from SeededRandom", () => {
    const a = new SeededRandom("crime-city-1");
    const b = new SeededRandom("crime-city-1");
    const seqA = Array.from({ length: 10 }, () => a.next());
    const seqB = Array.from({ length: 10 }, () => b.next());
    expect(seqA).toEqual(seqB);
  });

  it("FixedLoop steps consistently at 60Hz and clamps huge deltas", () => {
    const loop = new FixedLoop(60, 0.1);
    let steps = 0;
    loop.tick(1 / 60, () => {
      steps++;
    });
    expect(steps).toBe(1);

    let clampedSteps = 0;
    loop.tick(5.0, () => {
      clampedSteps++;
    });
    expect(clampedSteps).toBe(6);
  });

  it("EventBus dispatches and unsubscribes cleanly", () => {
    const bus = new EventBus();
    let count = 0;
    const off = bus.on("game:debugToggled", ({ enabled }) => {
      if (enabled) count++;
    });
    bus.emit("game:debugToggled", { enabled: true });
    expect(count).toBe(1);
    off();
    bus.emit("game:debugToggled", { enabled: true });
    expect(count).toBe(1);
  });

  it("ObjectPool recycles items without growing active count", () => {
    let created = 0;
    const pool = new ObjectPool(
      () => ({ id: ++created, active: false }),
      (item) => {
        item.active = false;
      },
      2,
    );
    expect(pool.freeCount).toBe(2);
    const a = pool.acquire();
    a.active = true;
    expect(pool.activeCount).toBe(1);
    pool.release(a);
    expect(pool.activeCount).toBe(0);
    expect(pool.freeCount).toBe(2);
    const b = pool.acquire();
    expect(b).toBe(a);
    expect(created).toBe(2);
  });
});

describe("Player movement and axis-separated collision", () => {
  function makeTestGrid() {
    const w = 16;
    const h = 16;
    const ground = new Uint16Array(w * h).fill(2);
    const walls = new Uint16Array(w * h);
    // Vertical wall at tx = 8 across ty = 2..12
    for (let ty = 2; ty <= 12; ty++) {
      walls[ty * w + 8] = 14;
    }
    return createWorldGrid(w, h, ground, walls);
  }

  it("accelerates smoothly up to walk speed and sprints faster while draining stamina", () => {
    const grid = makeTestGrid();
    const player = createInitialPlayerState(
      4 * TILE_SIZE + 16,
      6 * TILE_SIZE + 16,
    );

    // Move right for 0.1s (should still be accelerating)
    for (let i = 0; i < 6; i++) {
      updatePlayerOnFoot(
        player,
        emptyInput({ moveX: 1 }),
        grid,
        balanceData.player,
        1 / 60,
      );
    }
    const midSpeed = player.vx;
    expect(midSpeed).toBeGreaterThan(0);
    expect(midSpeed).toBeLessThan(
      balanceData.player.walkSpeedTilesPerSec * TILE_SIZE,
    );

    // Move right for another 0.4s -> reaches full walk speed
    for (let i = 0; i < 24; i++) {
      updatePlayerOnFoot(
        player,
        emptyInput({ moveX: 1 }),
        grid,
        balanceData.player,
        1 / 60,
      );
    }
    expect(player.vx).toBeCloseTo(
      balanceData.player.walkSpeedTilesPerSec * TILE_SIZE,
      1,
    );

    // Sprint down and check stamina drain
    const staminaBefore = player.stamina;
    for (let i = 0; i < 30; i++) {
      updatePlayerOnFoot(
        player,
        emptyInput({ moveY: 1, sprint: true }),
        grid,
        balanceData.player,
        1 / 60,
      );
    }
    expect(player.stamina).toBeLessThan(staminaBefore);
    expect(player.vy).toBeCloseTo(
      balanceData.player.sprintSpeedTilesPerSec * TILE_SIZE,
      1,
    );
  });

  it("slides smoothly along Y when pushing diagonally into a vertical wall", () => {
    const grid = makeTestGrid();
    // Place player just left of wall at tx = 8 (x = 256)
    const player = createInitialPlayerState(
      8 * TILE_SIZE - 14,
      5 * TILE_SIZE + 16,
    );
    const startY = player.y;

    const diag = Math.SQRT1_2;
    for (let i = 0; i < 30; i++) {
      updatePlayerOnFoot(
        player,
        emptyInput({ moveX: diag, moveY: diag }),
        grid,
        balanceData.player,
        1 / 60,
      );
    }

    // Player should be blocked from entering tx=8 (left edge of tile 8 is 256)
    expect(player.x + player.width * 0.5).toBeLessThanOrEqual(8 * TILE_SIZE);
    // Player should have slid downward significantly along Y
    expect(player.y).toBeGreaterThan(startY + TILE_SIZE * 1.2);
  });
});
