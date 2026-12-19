import { logger } from "../utils/logger.ts";
import {
  CURRENT_SCHEMA_VERSION,
  DEFAULT_SETTINGS,
  migrateSaveData,
  type GameSettings,
  type SaveDataV2,
} from "./SaveSchema.ts";

export const SAVE_STORAGE_KEY = "topdown_crime_city_save_v1";
export const SETTINGS_STORAGE_KEY = "topdown_crime_city_settings_v1";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface LoadResult {
  ok: boolean;
  data: SaveDataV2 | null;
  corrupted: boolean;
  message: string;
}

export class SaveManager {
  private readonly storage: StorageLike;

  constructor(storage?: StorageLike) {
    this.storage = storage ?? getBrowserStorage();
  }

  hasSave(): boolean {
    try {
      return this.storage.getItem(SAVE_STORAGE_KEY) !== null;
    } catch {
      return false;
    }
  }

  saveGame(payload: Omit<SaveDataV2, "schemaVersion" | "savedAtIso">): boolean {
    try {
      const full: SaveDataV2 = {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        savedAtIso: new Date().toISOString(),
        ...payload,
      };
      this.storage.setItem(SAVE_STORAGE_KEY, JSON.stringify(full));
      return true;
    } catch (err) {
      logger.warn("SaveManager", "Failed to write save to storage", err);
      return false;
    }
  }

  loadGame(): LoadResult {
    try {
      const raw = this.storage.getItem(SAVE_STORAGE_KEY);
      if (raw === null) {
        return {
          ok: false,
          data: null,
          corrupted: false,
          message: "No saved game found.",
        };
      }
      const parsed: unknown = JSON.parse(raw);
      const migrated = migrateSaveData(parsed);
      if (!migrated) {
        logger.warn("SaveManager", "Invalid save schema; starting fresh");
        return {
          ok: false,
          data: null,
          corrupted: true,
          message:
            "Save file was corrupted or incompatible. Starting a new game.",
        };
      }
      return {
        ok: true,
        data: migrated,
        corrupted: false,
        message: "Save loaded.",
      };
    } catch (err) {
      logger.warn("SaveManager", "Corrupt JSON in save storage", err);
      return {
        ok: false,
        data: null,
        corrupted: true,
        message: "Save file was corrupted. Starting a new game.",
      };
    }
  }

  clearSave(): void {
    try {
      this.storage.removeItem(SAVE_STORAGE_KEY);
    } catch {
      // ignore storage failure
    }
  }

  saveSettings(settings: GameSettings): boolean {
    try {
      this.storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
      return true;
    } catch {
      return false;
    }
  }

  loadSettings(): GameSettings {
    try {
      const raw = this.storage.getItem(SETTINGS_STORAGE_KEY);
      if (!raw) return cloneDefaultSettings();
      const parsed = JSON.parse(raw) as Partial<GameSettings>;
      return {
        masterVolume:
          typeof parsed.masterVolume === "number"
            ? parsed.masterVolume
            : DEFAULT_SETTINGS.masterVolume,
        musicVolume:
          typeof parsed.musicVolume === "number"
            ? parsed.musicVolume
            : DEFAULT_SETTINGS.musicVolume,
        sfxVolume:
          typeof parsed.sfxVolume === "number"
            ? parsed.sfxVolume
            : DEFAULT_SETTINGS.sfxVolume,
        screenShake:
          typeof parsed.screenShake === "boolean"
            ? parsed.screenShake
            : DEFAULT_SETTINGS.screenShake,
        colorblindWanted:
          typeof parsed.colorblindWanted === "boolean"
            ? parsed.colorblindWanted
            : DEFAULT_SETTINGS.colorblindWanted,
        uiScale:
          typeof parsed.uiScale === "number"
            ? parsed.uiScale
            : DEFAULT_SETTINGS.uiScale,
        keyBindings: parsed.keyBindings
          ? { ...cloneDefaultSettings().keyBindings, ...parsed.keyBindings }
          : cloneDefaultSettings().keyBindings,
      };
    } catch {
      return cloneDefaultSettings();
    }
  }
}

function cloneDefaultSettings(): GameSettings {
  return {
    ...DEFAULT_SETTINGS,
    keyBindings: { ...DEFAULT_SETTINGS.keyBindings },
  };
}

function getBrowserStorage(): StorageLike {
  if (typeof window !== "undefined" && window.localStorage) {
    return window.localStorage;
  }
  const memory = new Map<string, string>();
  return {
    getItem: (k) => memory.get(k) ?? null,
    setItem: (k, v) => {
      memory.set(k, v);
    },
    removeItem: (k) => {
      memory.delete(k);
    },
  };
}
