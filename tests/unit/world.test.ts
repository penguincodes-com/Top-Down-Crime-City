import { describe, expect, it } from "vitest";
import { createInitialPlayerState } from "../../src/entities/PlayerState.ts";
import { DayNightSystem } from "../../src/systems/DayNightSystem.ts";
import { findPathAStar, PathCache } from "../../src/systems/Pathfinding.ts";
import { PedestrianSystem } from "../../src/systems/PedestrianSystem.ts";
import { TrafficLightSystem } from "../../src/systems/TrafficLightSystem.ts";
import { TrafficSystem } from "../../src/systems/TrafficSystem.ts";
import { TILE_SIZE, tileToWorldCenter } from "../../src/utils/math.ts";
import { ChunkStreamer } from "../../src/world/ChunkStreamer.ts";
import { generateBroadCity } from "../../src/world/CityGenerator.ts";
import { WeatherSystem } from "../../src/world/WeatherSystem.ts";
import { createWorldGrid } from "../../src/world/WorldGrid.ts";
import missionsData from "../../data/missions.json";

function makeOpenGrid(w = 48, h = 48) {
  const ground = new Uint16Array(w * h).fill(2);
  const walls = new Uint16Array(w * h);
  return { ground, walls, grid: createWorldGrid(w, h, ground, walls) };
}

describe("Pathfinding & PathCache", () => {
  it("routes around a wall on a known small grid", () => {
    const { walls, grid } = makeOpenGrid(12, 12);
    // Wall from (5,2) to (5,7)
    for (let y = 2; y <= 7; y++) {
      walls[y * 12 + 5] = 14;
    }
    const res = findPathAStar(grid, 2, 5, 8, 5, 200);
    expect(res.reachedGoal).toBe(true);
    expect(res.waypoints.length).toBeGreaterThan(6);
    for (const wp of res.waypoints) {
      expect(grid.isSolidTile(wp.tx, wp.ty)).toBe(false);
    }
  });

  it("caps node expansions at 200 on unreachable or distant goals", () => {
    const { walls, grid } = makeOpenGrid(48, 48);
    // Seal off target at (40,40)
    for (let y = 38; y <= 42; y++) {
      for (let x = 38; x <= 42; x++) {
        if (x === 38 || x === 42 || y === 38 || y === 42) {
          walls[y * 48 + x] = 14;
        }
      }
    }
    const res = findPathAStar(grid, 2, 2, 40, 40, 200);
    expect(res.reachedGoal).toBe(false);
    expect(res.nodesExpanded).toBeLessThanOrEqual(200);
  });

  it("PathCache only recomputes when goal moves more than 3 tiles", () => {
    const { grid } = makeOpenGrid(32, 32);
    const cache = new PathCache(3, 200);

    const wp1 = cache.getNextWaypoint(1, grid, 2, 2, 10, 10);
    expect(wp1).not.toBeNull();

    // Move goal by 2 tiles -> still uses cached path heading toward (10,10)
    cache.getNextWaypoint(1, grid, 3, 2, 11, 11);
    const entryBefore = cache.getNextWaypoint(1, grid, 3, 2, 11, 11);
    expect(entryBefore).not.toBeNull();

    // Move goal by 6 tiles (> 3) -> recomputes path toward new goal
    const wpRecomputed = cache.getNextWaypoint(1, grid, 3, 2, 3, 18);
    expect(wpRecomputed).toEqual({ tx: 3, ty: 3 });
  });
});

describe("ChunkStreamer, TrafficLights, DayNight, Pedestrians, and Traffic", () => {
  it("ChunkStreamer loads visible+padding chunks and unloads distant chunks", () => {
    const streamer = new ChunkStreamer(208, 208, 16, 1);
    const diff1 = streamer.update(0, 0, 1280, 720);
    expect(diff1.loaded.length).toBeGreaterThan(0);
    expect(streamer.isChunkActive(0, 0)).toBe(true);
    expect(streamer.isChunkActive(12, 12)).toBe(false);

    const diff2 = streamer.update(5000, 5000, 1280, 720);
    expect(diff2.unloaded.length).toBeGreaterThan(0);
    expect(streamer.isChunkActive(0, 0)).toBe(false);
    expect(streamer.isChunkActive(11, 11)).toBe(true);
  });

  it("TrafficLightSystem alternates NS and EW safely on 8/2/8 timing", () => {
    const lights = new TrafficLightSystem([{ id: "i0", tx: 7, ty: 7 }], {
      greenSec: 8,
      yellowSec: 2,
      redSec: 8,
    });
    const st = lights.getLightAtIntersection(7, 7)!;
    expect(st.nsColor).toBe("green");
    expect(st.ewColor).toBe("red");

    lights.update(8.5);
    expect(st.nsColor).toBe("yellow");
    expect(st.ewColor).toBe("red");

    lights.update(2.0);
    expect(st.nsColor).toBe("red");
    expect(st.ewColor).toBe("green");
  });

  it("DayNightSystem cycles 24h in 12 real minutes and reduces night visibility by 30%", () => {
    const dn = new DayNightSystem(12, 0.7);
    dn.setTime(12, 1);
    expect(dn.getState().phase).toBe("day");
    expect(dn.getState().visibilityMultiplier).toBeCloseTo(1.0, 4);

    dn.setTime(23, 1);
    expect(dn.getState().phase).toBe("night");
    expect(dn.getState().visibilityMultiplier).toBeCloseTo(0.7, 4);

    // Advance 6 real minutes (360s) -> +12 hours -> 11:00 AM next day
    dn.update(360);
    expect(dn.getState().day).toBe(2);
    expect(dn.getState().hours).toBeCloseTo(11, 1);
  });

  it("PedestrianSystem spawns in active chunks and despawns outside 1.5 screens", () => {
    const { grid } = makeOpenGrid(48, 48);
    const lights = new TrafficLightSystem([], {
      greenSec: 8,
      yellowSec: 2,
      redSec: 8,
    });
    const peds = new PedestrianSystem();
    const player = createInitialPlayerState(8 * TILE_SIZE, 8 * TILE_SIZE);
    const activeChunks = [{ cx: 0, cy: 0, key: "0,0" }];

    for (let i = 0; i < 10; i++) {
      peds.update(0.4, grid, lights, player, activeChunks, 256, 256, 1280, 720);
    }
    expect(peds.pool.activeCount).toBeGreaterThan(0);

    // Move camera far away (> 1.5 screens) -> pedestrians recycle
    peds.update(
      0.1,
      grid,
      lights,
      player,
      [{ cx: 10, cy: 10, key: "10,10" }],
      5000,
      5000,
      1280,
      720,
    );
    expect(peds.pool.activeCount).toBe(0);
  });

  it("TrafficSystem maintains 2-tile following distance behind lead vehicle", () => {
    const w = 32;
    const h = 32;
    const ground = new Uint16Array(w * h).fill(2);
    const walls = new Uint16Array(w * h);
    for (let x = 0; x < w; x++) {
      ground[8 * w + x] = 4; // eastbound road row
    }
    const grid = createWorldGrid(w, h, ground, walls);
    const lights = new TrafficLightSystem([], {
      greenSec: 8,
      yellowSec: 2,
      redSec: 8,
    });
    const traffic = new TrafficSystem();

    // Lead stopped parked car at tx=10, ty=8; trailing NPC car at tx=8, ty=8
    traffic.spawnVehicleAt(
      "sedan",
      tileToWorldCenter(10),
      tileToWorldCenter(8),
      0,
      {
        isParked: true,
      },
    );
    const follower = traffic.spawnVehicleAt(
      "compact",
      tileToWorldCenter(8),
      tileToWorldCenter(8),
      0,
      {
        isNpcTraffic: true,
      },
    )!;
    follower.speed = 150;

    for (let i = 0; i < 40; i++) {
      traffic.update(
        1 / 60,
        grid,
        lights,
        new Set(),
        [],
        300,
        300,
        1280,
        720,
        null,
      );
    }
    // Follower should have slowed/stopped before getting within 2 tiles of lead car
    expect(follower.speed).toBeLessThan(10);
  });

  it("WeatherSystem transitions into rain and applies vehicle speed multiplier", () => {
    const weather = new WeatherSystem(0.88);
    expect(weather.getState().type).toBe("clear");
    expect(weather.getState().vehicleSpeedMultiplier).toBe(1.0);

    weather.setWeather("rain");
    for (let i = 0; i < 60; i++) weather.update(0.1);
    const st = weather.getState();
    expect(st.type).toBe("rain");
    expect(st.intensity).toBeCloseTo(1.0, 2);
    expect(st.vehicleSpeedMultiplier).toBeCloseTo(0.88, 2);
  });

  it("generateBroadCity builds a 512x512 (1,024-chunk) 4-district city with valid mission coordinates", () => {
    const city = generateBroadCity(512);
    expect(city.grid.widthTiles).toBe(512);
    expect(city.grid.heightTiles).toBe(512);
    expect(city.meta.buildings.length).toBeGreaterThan(200);
    expect(city.meta.intersections.length).toBeGreaterThan(500);

    expect(city.grid.getDistrictAtTile(60, 60)).toBe("downtown");
    expect(city.grid.getDistrictAtTile(320, 60)).toBe("residential");
    expect(city.grid.getDistrictAtTile(60, 320)).toBe("industrial");
    expect(city.grid.getDistrictAtTile(360, 360)).toBe("harbor");

    // Harbor bridges & piers walkable over water
    expect(city.grid.isSolidTile(343, 340)).toBe(false); // pier 1
    expect(city.grid.isSolidTile(359, 380)).toBe(false); // bridge
    expect(city.grid.isSolidTile(330, 330)).toBe(true); // bay water

    // Every mission coordinate in missions.json must land on a walkable tile
    for (const m of missionsData) {
      for (const s of m.steps) {
        if (typeof s.tx === "number" && typeof s.ty === "number") {
          expect(city.grid.isSolidTile(s.tx, s.ty)).toBe(false);
        }
      }
    }
  });
});
