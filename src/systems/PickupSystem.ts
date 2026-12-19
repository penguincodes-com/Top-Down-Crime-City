import type { EventBus } from "../core/EventBus.ts";
import type { PlayerState } from "../entities/types.ts";
import { distance } from "../utils/math.ts";
import { ObjectPool } from "../utils/pool.ts";
import type { CombatSystem } from "./CombatSystem.ts";
import type { EconomySystem } from "./EconomySystem.ts";

export type PickupKind = "cash" | "medkit" | "ammo" | "weapon";

export interface PickupState {
  id: number;
  active: boolean;
  kind: PickupKind;
  x: number;
  y: number;
  amount: number;
  weaponId?: string;
  ttlSec: number;
}

function createEmptyPickup(): PickupState {
  return {
    id: 0,
    active: false,
    kind: "cash",
    x: 0,
    y: 0,
    amount: 25,
    ttlSec: 45,
  };
}

function resetPickup(p: PickupState): void {
  p.active = false;
  p.amount = 25;
  p.weaponId = undefined;
  p.ttlSec = 45;
}

export class PickupSystem {
  readonly maxPickups = 48;
  readonly pool = new ObjectPool<PickupState>(
    createEmptyPickup,
    resetPickup,
    this.maxPickups,
  );
  private nextId = 9000;

  spawn(
    kind: PickupKind,
    x: number,
    y: number,
    amount = 25,
    weaponId?: string,
  ): PickupState | null {
    if (this.pool.activeCount >= this.maxPickups) return null;
    const item = this.pool.acquire();
    item.id = this.nextId++;
    item.active = true;
    item.kind = kind;
    item.x = x;
    item.y = y;
    item.amount = amount;
    item.weaponId = weaponId;
    item.ttlSec = 60;
    return item;
  }

  update(
    dt: number,
    player: PlayerState,
    economy: EconomySystem,
    combat: CombatSystem,
    bus: EventBus,
  ): void {
    for (const p of this.pool.active) {
      p.ttlSec -= dt;
      if (p.ttlSec <= 0) {
        this.pool.release(p);
        continue;
      }

      if (distance(player.x, player.y, p.x, p.y) <= 28) {
        if (p.kind === "cash") {
          economy.addCash(player, p.amount, "pickup", bus);
          bus.emit("ui:toast", { text: `+$${p.amount}`, tone: "success" });
        } else if (p.kind === "medkit") {
          if (player.hp < player.maxHp) {
            player.hp = Math.min(player.maxHp, player.hp + 35);
          } else {
            player.medkits++;
          }
          bus.emit("ui:toast", { text: "Picked up Medkit", tone: "success" });
        } else if (p.kind === "ammo") {
          const slot = player.weapons.find((w) => w.id !== "melee");
          if (slot) {
            combat.giveOrRefillWeapon(player, slot.id, p.amount);
          }
          bus.emit("ui:toast", { text: "Picked up Ammo", tone: "info" });
        } else if (p.kind === "weapon" && p.weaponId) {
          combat.giveOrRefillWeapon(player, p.weaponId, p.amount);
          bus.emit("ui:toast", {
            text: `Picked up ${p.weaponId.toUpperCase()}`,
            tone: "success",
          });
        }
        bus.emit("audio:play", { key: "pickup" });
        this.pool.release(p);
      }
    }
  }

  clearAll(): void {
    this.pool.releaseAll();
  }
}
