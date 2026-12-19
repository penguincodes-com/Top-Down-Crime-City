import { describe, expect, it } from "vitest";
import balanceData from "../../data/balance.json";
import { EventBus } from "../../src/core/EventBus.ts";
import { createInitialPlayerState } from "../../src/entities/PlayerState.ts";
import { PedestrianSystem } from "../../src/systems/PedestrianSystem.ts";
import { PoliceSystem } from "../../src/systems/PoliceSystem.ts";
import { WantedSystem } from "../../src/systems/WantedSystem.ts";
import { TILE_SIZE, tileToWorldCenter } from "../../src/utils/math.ts";
import { createWorldGrid } from "../../src/world/WorldGrid.ts";

function makeGrid(withWallAtX?: number) {
  const w = 32;
  const h = 32;
  const ground = new Uint16Array(w * h).fill(2);
  const walls = new Uint16Array(w * h);
  if (withWallAtX !== undefined) {
    for (let y = 0; y < h; y++) {
      walls[y * w + withWallAtX] = 14;
    }
  }
  return createWorldGrid(w, h, ground, walls);
}

describe("WantedSystem escalation, night visibility, cooldown decay, and arrest", () => {
  it("only escalates when witnessed with unobstructed line of sight", () => {
    const bus = new EventBus();
    const wanted = new WantedSystem(balanceData.wanted);
    const peds = new PedestrianSystem();
    const police = new PoliceSystem();
    const player = createInitialPlayerState(
      tileToWorldCenter(5),
      tileToWorldCenter(5),
    );

    // Wall at tx=7 blocks witness at tx=9
    const blockedGrid = makeGrid(7);
    const witnessBlocked = peds.pool.acquire();
    witnessBlocked.id = 1;
    witnessBlocked.active = true;
    witnessBlocked.x = tileToWorldCenter(9);
    witnessBlocked.y = tileToWorldCenter(5);

    const increasedBlocked = wanted.reportCrime(
      "public_shooting",
      player.x,
      player.y,
      player,
      blockedGrid,
      peds.pool.active,
      police.officers.active,
      1.0,
      bus,
    );
    expect(increasedBlocked).toBe(false);
    expect(player.wantedStars).toBe(0);

    // Clear LOS within 10 tiles -> increases
    const openGrid = makeGrid();
    const increasedOpen = wanted.reportCrime(
      "attack_civilian",
      player.x,
      player.y,
      player,
      openGrid,
      peds.pool.active,
      police.officers.active,
      1.0,
      bus,
    );
    expect(increasedOpen).toBe(true);
    expect(player.wantedStars).toBe(1);
  });

  it("shrinks witness detection radius by 30% at night", () => {
    const bus = new EventBus();
    const wanted = new WantedSystem(balanceData.wanted);
    const peds = new PedestrianSystem();
    const police = new PoliceSystem();
    const grid = makeGrid();
    const player = createInitialPlayerState(
      tileToWorldCenter(5),
      tileToWorldCenter(5),
    );

    // Civilian 8.5 tiles away: visible by day (10 tiles), unseen at night (7 tiles)
    const civ = peds.pool.acquire();
    civ.id = 2;
    civ.active = true;
    civ.x = player.x + 8.5 * TILE_SIZE;
    civ.y = player.y;

    const nightWitnessed = wanted.reportCrime(
      "car_theft",
      player.x,
      player.y,
      player,
      grid,
      peds.pool.active,
      police.officers.active,
      0.7,
      bus,
    );
    expect(nightWitnessed).toBe(false);
    expect(player.wantedStars).toBe(0);

    const dayWitnessed = wanted.reportCrime(
      "car_theft",
      player.x,
      player.y,
      player,
      grid,
      peds.pool.active,
      police.officers.active,
      1.0,
      bus,
    );
    expect(dayWitnessed).toBe(true);
    expect(player.wantedStars).toBe(1);
  });

  it("decays wanted stars after 20s + 10s*(stars-1) out of sight", () => {
    const bus = new EventBus();
    const wanted = new WantedSystem(balanceData.wanted);
    const player = createInitialPlayerState(100, 100);
    player.wantedStars = 2;

    // 2 stars require 30s out of sight to drop to 1
    wanted.update(25, player, false, bus);
    expect(player.wantedStars).toBe(2);

    // Spotted resets out-of-sight timer
    wanted.update(1, player, true, bus);
    expect(wanted.getOutOfSightTimer()).toBe(0);

    wanted.update(30, player, false, bus);
    expect(player.wantedStars).toBe(1);

    // 1 star requires 20s to clear
    wanted.update(20, player, false, bus);
    expect(player.wantedStars).toBe(0);
  });

  it("arrest fines cash, keeps 50% remaining, clears stars, and respawns at hospital/precinct", () => {
    const bus = new EventBus();
    const wanted = new WantedSystem(balanceData.wanted);
    const player = createInitialPlayerState(100, 100);
    player.cash = 1000;
    player.wantedStars = 2; // fine = 300 -> 700 -> 50% = 350

    const res = wanted.arrestOrHospitalizePlayer(
      player,
      [
        {
          id: "hosp",
          district: "downtown",
          footprint: { tx: 20, ty: 20, w: 4, h: 4 },
          doorTile: { tx: 22, ty: 23 },
          interiorFlag: true,
          role: "hospital",
          label: "Mercy General",
        },
      ],
      bus,
      true,
    );

    expect(res.fine).toBe(300);
    expect(player.cash).toBe(350);
    expect(player.wantedStars).toBe(0);
    expect(player.x).toBe(22 * TILE_SIZE + 16);
  });
});

describe("PoliceSystem star tiers", () => {
  it("scales responders across stars 1 to 5", () => {
    const police = new PoliceSystem();
    expect(police.getPlanForStars(1)).toMatchObject({
      officers: 2,
      cruisers: 1,
    });
    expect(police.getPlanForStars(2)).toMatchObject({
      officers: 2,
      cruisers: 2,
    });
    expect(police.getPlanForStars(3)).toMatchObject({
      cruisers: 4,
      roadblocks: 1,
    });
    expect(police.getPlanForStars(4)).toMatchObject({
      cruisers: 6,
      helicopter: true,
      spikeStrips: 2,
    });
    expect(police.getPlanForStars(5)).toMatchObject({
      swatVans: 2,
      heavyArmor: true,
      roadblocks: 3,
    });
  });
});
