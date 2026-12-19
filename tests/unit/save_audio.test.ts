import { describe, expect, it } from "vitest";
import { EventBus } from "../../src/core/EventBus.ts";
import { createInitialPlayerState } from "../../src/entities/PlayerState.ts";
import {
  SaveManager,
  SAVE_STORAGE_KEY,
  type StorageLike,
} from "../../src/save/SaveManager.ts";
import {
  CURRENT_SCHEMA_VERSION,
  migrateSaveData,
  type SaveDataV1,
} from "../../src/save/SaveSchema.ts";
import {
  AudioSystem,
  type AudioAdapter,
} from "../../src/systems/AudioSystem.ts";
import { createWorldGrid } from "../../src/world/WorldGrid.ts";

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

describe("SaveManager and schema migrations", () => {
  it("saves and loads versioned SaveDataV2 cleanly", () => {
    const store = createMemoryStorage();
    const mgr = new SaveManager(store);
    expect(mgr.hasSave()).toBe(false);

    const ok = mgr.saveGame({
      player: {
        x: 400,
        y: 500,
        hp: 85,
        cash: 1250,
        reputation: 25,
        weapons: [
          {
            id: "pistol",
            ammoInMag: 10,
            reserveAmmo: 40,
            reloadTimer: 0,
            cooldownTimer: 0,
          },
        ],
        activeWeaponIndex: 0,
        medkits: 2,
        outfitTint: 0x8cc4ff,
      },
      garage: [{ kind: "sports", hp: 100 }],
      completedMissions: ["m1_welcome_run"],
      activeMissionId: "m2_hot_wheels",
      unlockedDistricts: ["downtown", "residential", "industrial"],
      world: { day: 3, hours: 14.5 },
    });
    expect(ok).toBe(true);
    expect(mgr.hasSave()).toBe(true);

    const loaded = mgr.loadGame();
    expect(loaded.ok).toBe(true);
    expect(loaded.corrupted).toBe(false);
    expect(loaded.data?.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(loaded.data?.player.cash).toBe(1250);
    expect(loaded.data?.garage[0]?.kind).toBe("sports");
  });

  it("migrates v1 save data to v2 with district unlocks and outfit tint", () => {
    const v1: SaveDataV1 = {
      schemaVersion: 1,
      savedAtIso: "2026-12-01T00:00:00Z",
      player: {
        x: 200,
        y: 300,
        hp: 90,
        cash: 700,
        reputation: 20,
        weapons: [],
        activeWeaponIndex: 0,
        medkits: 1,
      },
      garage: [],
      completedMissions: ["m1_welcome_run"],
      world: { day: 2, hours: 18 },
    };

    const migrated = migrateSaveData(v1);
    expect(migrated).not.toBeNull();
    expect(migrated?.schemaVersion).toBe(2);
    expect(migrated?.unlockedDistricts).toContain("industrial");
    expect(migrated?.player.outfitTint).toBe(0xffffff);
  });

  it("handles corrupt JSON or invalid save payloads gracefully without crashing", () => {
    const store = createMemoryStorage();
    store.setItem(SAVE_STORAGE_KEY, "{not-valid-json");
    const mgr = new SaveManager(store);

    const res = mgr.loadGame();
    expect(res.ok).toBe(false);
    expect(res.corrupted).toBe(true);
    expect(res.data).toBeNull();

    store.setItem(SAVE_STORAGE_KEY, JSON.stringify({ schemaVersion: 999 }));
    const res2 = mgr.loadGame();
    expect(res2.ok).toBe(false);
    expect(res2.corrupted).toBe(true);
  });
});

describe("AudioSystem autoplay lock and surface audio events", () => {
  it("stays silent until unlocked and plays surface-varied footsteps once unlocked", () => {
    const played: Array<{ key: string; rate: number }> = [];
    const adapter: AudioAdapter = {
      unlock: () => {},
      setVolumes: () => {},
      playSfx: (key, _vol, rate = 1) => played.push({ key, rate }),
      updateEngineLoop: () => {},
      updateSirenLoop: () => {},
      setDistrictMusic: () => {},
      destroy: () => {},
    };

    const bus = new EventBus();
    const audio = new AudioSystem(adapter);
    audio.attachBus(bus);

    // Before unlock -> suppressed
    bus.emit("weapon:fired", {
      weaponId: "pistol",
      x: 0,
      y: 0,
      angle: 0,
      isPlayer: true,
    });
    expect(played.length).toBe(0);

    // After unlock -> plays SFX and surface-pitched footsteps
    audio.unlock();
    bus.emit("weapon:fired", {
      weaponId: "pistol",
      x: 0,
      y: 0,
      angle: 0,
      isPlayer: true,
    });
    expect(played.some((p) => p.key === "pistol")).toBe(true);

    const grid = createWorldGrid(
      16,
      16,
      new Uint16Array(256).fill(1),
      new Uint16Array(256),
    ); // grass
    const player = createInitialPlayerState(64, 64);
    player.vx = 120;
    audio.update(0.1, player, grid, new Set(), true);
    expect(played.some((p) => p.key === "footstep" && p.rate < 0.85)).toBe(
      true,
    );
  });
});
