import {
  DEFAULT_KEY_BINDINGS,
  type KeyBindings,
} from "../core/InputManager.ts";
import type { WeaponSlotState } from "../entities/types.ts";
import type { StoredGarageVehicle } from "../systems/VehicleSystem.ts";

export const CURRENT_SCHEMA_VERSION = 2;

export interface GameSettings {
  masterVolume: number;
  musicVolume: number;
  sfxVolume: number;
  screenShake: boolean;
  colorblindWanted: boolean;
  uiScale: number;
  keyBindings: KeyBindings;
}

export const DEFAULT_SETTINGS: GameSettings = {
  masterVolume: 0.8,
  musicVolume: 0.5,
  sfxVolume: 0.85,
  screenShake: true,
  colorblindWanted: false,
  uiScale: 1,
  keyBindings: {
    moveUp: [...DEFAULT_KEY_BINDINGS.moveUp],
    moveDown: [...DEFAULT_KEY_BINDINGS.moveDown],
    moveLeft: [...DEFAULT_KEY_BINDINGS.moveLeft],
    moveRight: [...DEFAULT_KEY_BINDINGS.moveRight],
    sprint: [...DEFAULT_KEY_BINDINGS.sprint],
    attack: [...DEFAULT_KEY_BINDINGS.attack],
    interact: [...DEFAULT_KEY_BINDINGS.interact],
    nextWeapon: [...DEFAULT_KEY_BINDINGS.nextWeapon],
    prevWeapon: [...DEFAULT_KEY_BINDINGS.prevWeapon],
    reload: [...DEFAULT_KEY_BINDINGS.reload],
    useMedkit: [...DEFAULT_KEY_BINDINGS.useMedkit],
    pause: [...DEFAULT_KEY_BINDINGS.pause],
    toggleDebug: [...DEFAULT_KEY_BINDINGS.toggleDebug],
    toggleMapZoom: [...DEFAULT_KEY_BINDINGS.toggleMapZoom],
    openMissions: [...DEFAULT_KEY_BINDINGS.openMissions],
    cycleCamera: [...DEFAULT_KEY_BINDINGS.cycleCamera],
  },
};

export interface SaveDataV1 {
  schemaVersion: 1;
  savedAtIso: string;
  player: {
    x: number;
    y: number;
    hp: number;
    cash: number;
    reputation: number;
    weapons: WeaponSlotState[];
    activeWeaponIndex: number;
    medkits: number;
  };
  garage: StoredGarageVehicle[];
  completedMissions: string[];
  world: {
    day: number;
    hours: number;
  };
}

export interface SaveDataV2 {
  schemaVersion: 2;
  savedAtIso: string;
  player: {
    x: number;
    y: number;
    hp: number;
    cash: number;
    reputation: number;
    weapons: WeaponSlotState[];
    activeWeaponIndex: number;
    medkits: number;
    outfitTint: number;
  };
  garage: StoredGarageVehicle[];
  completedMissions: string[];
  activeMissionId: string | null;
  unlockedDistricts: string[];
  world: {
    day: number;
    hours: number;
  };
}

export function migrateSaveData(raw: unknown): SaveDataV2 | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const version = obj.schemaVersion;
  if (typeof version !== "number") return null;

  if (version === 1) {
    const v1 = raw as Partial<SaveDataV1>;
    if (
      !v1.player ||
      typeof v1.player.x !== "number" ||
      typeof v1.player.y !== "number"
    ) {
      return null;
    }
    const rep =
      typeof v1.player.reputation === "number" ? v1.player.reputation : 0;
    const unlocked = ["downtown", "residential"];
    if (rep >= 15) unlocked.push("industrial");
    if (rep >= 35) unlocked.push("harbor");

    return {
      schemaVersion: 2,
      savedAtIso:
        typeof v1.savedAtIso === "string"
          ? v1.savedAtIso
          : new Date().toISOString(),
      player: {
        x: v1.player.x,
        y: v1.player.y,
        hp: typeof v1.player.hp === "number" ? v1.player.hp : 100,
        cash: typeof v1.player.cash === "number" ? v1.player.cash : 250,
        reputation: rep,
        weapons: Array.isArray(v1.player.weapons) ? v1.player.weapons : [],
        activeWeaponIndex:
          typeof v1.player.activeWeaponIndex === "number"
            ? v1.player.activeWeaponIndex
            : 0,
        medkits: typeof v1.player.medkits === "number" ? v1.player.medkits : 1,
        outfitTint: 0xffffff,
      },
      garage: Array.isArray(v1.garage) ? v1.garage.slice(0, 3) : [],
      completedMissions: Array.isArray(v1.completedMissions)
        ? v1.completedMissions
        : [],
      activeMissionId: null,
      unlockedDistricts: unlocked,
      world: {
        day: typeof v1.world?.day === "number" ? v1.world.day : 1,
        hours: typeof v1.world?.hours === "number" ? v1.world.hours : 9,
      },
    };
  }

  if (version === 2) {
    const v2 = raw as Partial<SaveDataV2>;
    if (
      !v2.player ||
      typeof v2.player.x !== "number" ||
      typeof v2.player.y !== "number" ||
      typeof v2.player.cash !== "number" ||
      !Array.isArray(v2.player.weapons) ||
      !v2.world ||
      typeof v2.world.hours !== "number"
    ) {
      return null;
    }
    return {
      schemaVersion: 2,
      savedAtIso:
        typeof v2.savedAtIso === "string"
          ? v2.savedAtIso
          : new Date().toISOString(),
      player: {
        x: v2.player.x,
        y: v2.player.y,
        hp: typeof v2.player.hp === "number" ? v2.player.hp : 100,
        cash: v2.player.cash,
        reputation:
          typeof v2.player.reputation === "number" ? v2.player.reputation : 0,
        weapons: v2.player.weapons,
        activeWeaponIndex:
          typeof v2.player.activeWeaponIndex === "number"
            ? v2.player.activeWeaponIndex
            : 0,
        medkits: typeof v2.player.medkits === "number" ? v2.player.medkits : 1,
        outfitTint:
          typeof v2.player.outfitTint === "number"
            ? v2.player.outfitTint
            : 0xffffff,
      },
      garage: Array.isArray(v2.garage) ? v2.garage.slice(0, 3) : [],
      completedMissions: Array.isArray(v2.completedMissions)
        ? v2.completedMissions
        : [],
      activeMissionId:
        typeof v2.activeMissionId === "string" ? v2.activeMissionId : null,
      unlockedDistricts: Array.isArray(v2.unlockedDistricts)
        ? v2.unlockedDistricts
        : ["downtown", "residential"],
      world: {
        day: typeof v2.world.day === "number" ? v2.world.day : 1,
        hours: v2.world.hours,
      },
    };
  }

  return null;
}
