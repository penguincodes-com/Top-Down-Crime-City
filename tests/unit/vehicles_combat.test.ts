import { describe, expect, it } from "vitest";
import balanceData from "../../data/balance.json";
import { EventBus } from "../../src/core/EventBus.ts";
import type { InputSnapshot } from "../../src/core/InputManager.ts";
import { createInitialPlayerState } from "../../src/entities/PlayerState.ts";
import { CombatSystem } from "../../src/systems/CombatSystem.ts";
import { PedestrianSystem } from "../../src/systems/PedestrianSystem.ts";
import { TrafficSystem } from "../../src/systems/TrafficSystem.ts";
import {
  GarageStorage,
  pxPerSecToKmh,
  repairVehicle,
  tryEnterOrExitVehicle,
  updatePlayerVehicle,
} from "../../src/systems/VehicleSystem.ts";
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

function makeArenaGrid(w = 32, h = 32) {
  const ground = new Uint16Array(w * h).fill(3);
  const walls = new Uint16Array(w * h);
  return createWorldGrid(w, h, ground, walls);
}

describe("Vehicle entry, driving physics, damage, and garage storage", () => {
  it("enters vehicle within 1.5 tiles, accelerates/turns, and inflicts bailout damage above 5 km/h", () => {
    const grid = makeArenaGrid();
    const bus = new EventBus();
    const peds = new PedestrianSystem();
    const traffic = new TrafficSystem();
    const player = createInitialPlayerState(
      tileToWorldCenter(8),
      tileToWorldCenter(8),
    );

    const car = traffic.spawnVehicleAt(
      "sports",
      tileToWorldCenter(9),
      tileToWorldCenter(8),
      0,
      {
        isParked: true,
      },
    )!;

    let theftEmitted = false;
    bus.on("crime:committed", ({ type }) => {
      if (type === "car_theft") theftEmitted = true;
    });

    const entered = tryEnterOrExitVehicle(
      player,
      traffic,
      peds,
      grid,
      bus,
      balanceData.vehicles,
    );
    expect(entered).toBe(true);
    expect(player.vehicleId).toBe(car.id);
    expect(theftEmitted).toBe(true);

    // Accelerate forward and steer slightly right
    for (let i = 0; i < 60; i++) {
      updatePlayerVehicle(
        player,
        traffic,
        peds,
        grid,
        bus,
        emptyInput({ moveY: -1, moveX: 0.4 }),
        balanceData.vehicles,
        1 / 60,
      );
    }

    expect(pxPerSecToKmh(car.speed)).toBeGreaterThan(20);
    expect(car.angle).toBeGreaterThan(0);

    // Exit while moving fast -> takes minor damage
    const hpBeforeExit = player.hp;
    const exited = tryEnterOrExitVehicle(
      player,
      traffic,
      peds,
      grid,
      bus,
      balanceData.vehicles,
    );
    expect(exited).toBe(true);
    expect(player.vehicleId).toBeNull();
    expect(player.hp).toBeLessThan(hpBeforeExit);
  });

  it("disables vehicle at 0 HP until repaired and stores up to 3 vehicles in garage", () => {
    const grid = makeArenaGrid();
    const bus = new EventBus();
    const peds = new PedestrianSystem();
    const traffic = new TrafficSystem();
    const player = createInitialPlayerState(
      tileToWorldCenter(8),
      tileToWorldCenter(8),
    );
    const car = traffic.spawnVehicleAt(
      "compact",
      tileToWorldCenter(8),
      tileToWorldCenter(8),
      0,
      {
        isParked: true,
      },
    )!;

    tryEnterOrExitVehicle(
      player,
      traffic,
      peds,
      grid,
      bus,
      balanceData.vehicles,
    );
    car.hp = 0;

    for (let i = 0; i < 30; i++) {
      updatePlayerVehicle(
        player,
        traffic,
        peds,
        grid,
        bus,
        emptyInput({ moveY: -1 }),
        balanceData.vehicles,
        1 / 60,
      );
    }
    expect(car.speed).toBe(0);

    repairVehicle(car);
    expect(car.hp).toBe(car.maxHp);

    const garage = new GarageStorage();
    expect(garage.storeVehicle("compact", 100)).toBe(true);
    expect(garage.storeVehicle("sedan", 85)).toBe(true);
    expect(garage.storeVehicle("sports", 100)).toBe(true);
    expect(garage.storeVehicle("van", 100)).toBe(false);
    expect(garage.getStored().length).toBe(3);
    expect(garage.retrieveVehicle(1)?.kind).toBe("sedan");
    expect(garage.getStored().length).toBe(2);
  });

  it("knocks down pedestrians hit by moving vehicle with 3s recovery", () => {
    const grid = makeArenaGrid();
    const bus = new EventBus();
    const peds = new PedestrianSystem();
    const traffic = new TrafficSystem();
    const player = createInitialPlayerState(
      tileToWorldCenter(6),
      tileToWorldCenter(8),
    );
    const car = traffic.spawnVehicleAt(
      "sedan",
      tileToWorldCenter(6),
      tileToWorldCenter(8),
      0,
      {
        isParked: true,
      },
    )!;
    const ped = peds.pool.acquire();
    ped.id = 999;
    ped.active = true;
    ped.x = car.x + 28;
    ped.y = car.y;

    tryEnterOrExitVehicle(
      player,
      traffic,
      peds,
      grid,
      bus,
      balanceData.vehicles,
    );
    car.speed = 220;
    car.vx = 220;

    updatePlayerVehicle(
      player,
      traffic,
      peds,
      grid,
      bus,
      emptyInput({ moveY: -1 }),
      balanceData.vehicles,
      1 / 60,
    );

    expect(ped.knockedDownTimer).toBeCloseTo(3, 1);
    expect(ped.state).toBe("knocked_down");
    expect(ped.hp).toBeLessThan(60);
  });
});

describe("Combat system (melee, ranged projectiles, reload)", () => {
  it("hits pedestrians in front with melee and damages via pistol projectiles", () => {
    const grid = makeArenaGrid();
    const bus = new EventBus();
    const peds = new PedestrianSystem();
    const traffic = new TrafficSystem();
    const combat = new CombatSystem();
    const player = createInitialPlayerState(
      tileToWorldCenter(8),
      tileToWorldCenter(8),
    );
    player.aimAngle = 0;

    const ped = peds.pool.acquire();
    ped.id = 777;
    ped.active = true;
    ped.hp = 60;
    ped.x = player.x + 30;
    ped.y = player.y;

    // Slot 0 = melee
    combat.updatePlayerCombat(
      player,
      emptyInput({ attackPressed: true }),
      null,
      null,
      peds,
      bus,
      [],
      1 / 60,
    );
    expect(ped.hp).toBe(35);

    // Switch to pistol (slot 1), move ped down range, fire & step projectile
    ped.knockedDownTimer = 0;
    ped.x = player.x + TILE_SIZE * 4;
    combat.updatePlayerCombat(
      player,
      emptyInput({ nextWeaponPressed: true }),
      null,
      null,
      peds,
      bus,
      [],
      1 / 60,
    );
    expect(player.activeWeaponIndex).toBe(1);

    const ammoBefore = player.weapons[1]!.ammoInMag;
    combat.updatePlayerCombat(
      player,
      emptyInput({ attackPressed: true }),
      player.x + 200,
      player.y,
      peds,
      bus,
      [],
      1 / 60,
    );
    expect(player.weapons[1]!.ammoInMag).toBe(ammoBefore - 1);
    expect(combat.projectiles.activeCount).toBe(1);

    for (let i = 0; i < 20; i++) {
      combat.updateProjectilesAndEffects(
        1 / 60,
        grid,
        player,
        peds,
        traffic,
        [],
        bus,
      );
    }
    expect(ped.hp).toBeLessThan(35);
  });
});
