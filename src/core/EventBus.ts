import type { CrimeType } from "../entities/types.ts";

export interface GameEvents {
  "game:pauseToggled": { paused: boolean };
  "game:debugToggled": { enabled: boolean };
  "player:damaged": { amount: number; hp: number; source: string };
  "player:arrested": { fine: number; lostCash: number };
  "player:enteredVehicle": { vehicleId: number };
  "player:exitedVehicle": { vehicleId: number; speedKmh: number };
  "weapon:fired": {
    weaponId: string;
    x: number;
    y: number;
    angle: number;
    isPlayer: boolean;
  };
  "weapon:melee": {
    weaponId: string;
    x: number;
    y: number;
    angle: number;
    isPlayer: boolean;
  };
  "crime:committed": {
    type: CrimeType;
    x: number;
    y: number;
    perpetratorIsPlayer: boolean;
  };
  "wanted:changed": { stars: number; previousStars: number; reason: string };
  "mission:started": { missionId: string; title: string };
  "mission:stepChanged": {
    missionId: string;
    stepIndex: number;
    description: string;
  };
  "mission:completed": {
    missionId: string;
    rewardCash: number;
    rewardRep: number;
  };
  "mission:failed": { missionId: string; reason: string };
  "economy:cashChanged": { cash: number; delta: number; reason: string };
  "economy:reputationChanged": { reputation: number; delta: number };
  "audio:play": {
    key: string;
    x?: number;
    y?: number;
    volume?: number;
    pitch?: number;
  };
  "save:requested": { reason: "manual" | "autosave" | "mission" | "garage" };
  "save:completed": { ok: boolean; message: string };
  "ui:toast": { text: string; tone?: "info" | "warn" | "danger" | "success" };
}

type Listener<T> = (payload: T) => void;

export class EventBus {
  private readonly listeners = new Map<
    keyof GameEvents,
    Set<Listener<never>>
  >();

  on<K extends keyof GameEvents>(
    event: K,
    listener: Listener<GameEvents[K]>,
  ): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener as Listener<never>);
    return () => this.off(event, listener);
  }

  off<K extends keyof GameEvents>(
    event: K,
    listener: Listener<GameEvents[K]>,
  ): void {
    const set = this.listeners.get(event);
    if (!set) return;
    set.delete(listener as Listener<never>);
  }

  emit<K extends keyof GameEvents>(event: K, payload: GameEvents[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const listener of [...set]) {
      (listener as Listener<GameEvents[K]>)(payload);
    }
  }

  clear(): void {
    this.listeners.clear();
  }
}
