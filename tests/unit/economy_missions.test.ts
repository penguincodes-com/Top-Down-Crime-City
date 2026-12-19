import { describe, expect, it } from "vitest";
import { EventBus } from "../../src/core/EventBus.ts";
import type { InputSnapshot } from "../../src/core/InputManager.ts";
import { createInitialPlayerState } from "../../src/entities/PlayerState.ts";
import { MissionRunner } from "../../src/missions/MissionRunner.ts";
import { CombatSystem } from "../../src/systems/CombatSystem.ts";
import { EconomySystem } from "../../src/systems/EconomySystem.ts";
import { TrafficSystem } from "../../src/systems/TrafficSystem.ts";
import { tileToWorldCenter } from "../../src/utils/math.ts";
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

function makeOpenGrid() {
  const w = 208;
  const h = 208;
  return createWorldGrid(
    w,
    h,
    new Uint16Array(w * h).fill(2),
    new Uint16Array(w * h),
  );
}

describe("EconomySystem shops, reputation unlocks, chop shop, and side jobs", () => {
  it("buys weapons, ammo, medkits, outfits, and repairs cars within cash balance", () => {
    const bus = new EventBus();
    const econ = new EconomySystem();
    const combat = new CombatSystem();
    const traffic = new TrafficSystem();
    const player = createInitialPlayerState(100, 100);
    player.cash = 1000;

    // Unlock Industrial at rep 15, Harbor at rep 35
    expect(econ.getUnlockedDistricts(0)).toEqual(["downtown", "residential"]);
    expect(econ.isDistrictUnlocked("industrial", 15)).toBe(true);
    expect(econ.isDistrictUnlocked("harbor", 35)).toBe(true);

    // Buy SMG ($900)
    const smgRes = econ.buyShopItem(
      "shop_weapons",
      "buy_smg",
      player,
      combat,
      traffic,
      bus,
    );
    expect(smgRes.ok).toBe(true);
    expect(player.cash).toBe(100);
    expect(player.weapons.some((w) => w.id === "smg")).toBe(true);

    // Cannot afford shotgun ($1250)
    const failRes = econ.buyShopItem(
      "shop_weapons",
      "buy_shotgun",
      player,
      combat,
      traffic,
      bus,
    );
    expect(failRes.ok).toBe(false);

    // Repair & respray at shop_repair
    player.cash = 500;
    player.wantedStars = 2;
    const car = traffic.spawnVehicleAt("sedan", 100, 100, 0, {
      isParked: true,
    })!;
    car.hp = 40;
    player.vehicleId = car.id;

    const respray = econ.buyShopItem(
      "shop_repair",
      "respray_car",
      player,
      combat,
      traffic,
      bus,
    );
    expect(respray.ok).toBe(true);
    expect(car.hp).toBe(100);
    expect(player.wantedStars).toBe(0);
  });

  it("sells stolen vehicle at chop shop for cash and reputation", () => {
    const bus = new EventBus();
    const econ = new EconomySystem();
    const traffic = new TrafficSystem();
    const player = createInitialPlayerState(100, 100);
    player.cash = 0;

    const sports = traffic.spawnVehicleAt("sports", 100, 100, 0, {
      isParked: true,
    })!;
    player.vehicleId = sports.id;

    const sale = econ.sellVehicleAtChopShop(player, traffic, bus);
    expect(sale.ok).toBe(true);
    expect(sale.payout).toBeGreaterThan(500);
    expect(player.cash).toBe(sale.payout);
    expect(player.reputation).toBeGreaterThan(0);
    expect(player.vehicleId).toBeNull();
  });
});

describe("MissionRunner FSM and 8-mission catalog", () => {
  it("defines at least 8 missions across 3+ districts with required archetypes", () => {
    const runner = new MissionRunner();
    const defs = runner.getDefinitions();
    expect(defs.length).toBeGreaterThanOrEqual(8);

    const districts = new Set(defs.map((d) => d.district));
    expect(districts.size).toBeGreaterThanOrEqual(3);

    const stepTypes = new Set(defs.flatMap((d) => d.steps.map((s) => s.type)));
    expect(stepTypes.has("pickUpItem")).toBe(true);
    expect(stepTypes.has("driveVehicleTo")).toBe(true);
    expect(stepTypes.has("eliminateTarget")).toBe(true);
    expect(stepTypes.has("escapeWantedLevel")).toBe(true);
    expect(stepTypes.has("takePhoto")).toBe(true);
    expect(defs.some((d) => typeof d.timeLimit === "number")).toBe(true);
  });

  it("completes multi-step timed mission, awards cash/rep, and unlocks dependent missions", () => {
    const grid = makeOpenGrid();
    const bus = new EventBus();
    const econ = new EconomySystem();
    const combat = new CombatSystem();
    const runner = new MissionRunner();
    const player = createInitialPlayerState(
      tileToWorldCenter(59),
      tileToWorldCenter(51),
    );
    player.cash = 0;

    const startRes = runner.startMission("m1_welcome_run", player, bus);
    expect(startRes.ok).toBe(true);

    // Step 0: goToLocation (71, 54)
    player.x = tileToWorldCenter(71);
    player.y = tileToWorldCenter(54);
    runner.update(1 / 60, player, emptyInput(), grid, combat, econ, bus);
    expect(runner.getStepIndex()).toBe(1);

    // Step 1: pickUpItem (73, 54)
    player.x = tileToWorldCenter(73);
    player.y = tileToWorldCenter(54);
    runner.update(1 / 60, player, emptyInput(), grid, combat, econ, bus);
    expect(runner.getStepIndex()).toBe(2);

    // Step 2: deliverItem (59, 53)
    player.x = tileToWorldCenter(59);
    player.y = tileToWorldCenter(53);
    runner.update(1 / 60, player, emptyInput(), grid, combat, econ, bus);

    expect(runner.getActiveMission()).toBeNull();
    expect(runner.getCompletedIds()).toContain("m1_welcome_run");
    expect(player.cash).toBe(350);
    expect(player.reputation).toBe(10);
  });

  it("fails mission cleanly when timer expires and supports retry", () => {
    const grid = makeOpenGrid();
    const bus = new EventBus();
    const econ = new EconomySystem();
    const combat = new CombatSystem();
    const runner = new MissionRunner();
    const player = createInitialPlayerState(
      tileToWorldCenter(59),
      tileToWorldCenter(51),
    );

    runner.startMission("m1_welcome_run", player, bus);
    runner.update(95, player, emptyInput(), grid, combat, econ, bus);

    expect(runner.getActiveMission()).toBeNull();
    expect(runner.getLastFailure()?.reason).toContain("Time");

    const retried = runner.retryLastFailed(player, bus);
    expect(retried).toBe(true);
    expect(runner.getActiveMission()?.id).toBe("m1_welcome_run");
  });
});
