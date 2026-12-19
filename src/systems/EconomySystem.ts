import balanceData from "../../data/balance.json";
import shopsData from "../../data/shops.json";
import type { EventBus } from "../core/EventBus.ts";
import type {
  DistrictId,
  PlayerState,
  VehicleKind,
} from "../entities/types.ts";
import { clamp, TILE_SIZE, tileToWorldCenter } from "../utils/math.ts";
import { SeededRandom } from "../utils/random.ts";
import type { WorldGrid } from "../world/WorldGrid.ts";
import type { CombatSystem } from "./CombatSystem.ts";
import { getVehicleSpec, type TrafficSystem } from "./TrafficSystem.ts";
import { findVehicleById, repairVehicle } from "./VehicleSystem.ts";

export interface ShopItemDef {
  id: string;
  kind: "weapon" | "ammo" | "medkit" | "cosmetic" | "repair" | "respray";
  targetId: string;
  label: string;
  price: number;
  description: string;
  repBonus?: number;
  tint?: string;
}

export interface ShopDef {
  id: string;
  title: string;
  items: ShopItemDef[];
}

export interface SideJobState {
  kind: "delivery" | "taxi";
  targetX: number;
  targetY: number;
  timeRemainingSec: number;
  rewardCash: number;
  label: string;
}

const SHOPS = shopsData as Record<string, ShopDef>;

export function getShopDef(shopId: string): ShopDef | undefined {
  return SHOPS[shopId];
}

export class EconomySystem {
  private readonly rng = new SeededRandom("economy-v1");
  private activeOutfitTint = 0xffffff;
  private ownedCosmetics = new Set<string>(["crimson"]);
  private sideJob: SideJobState | null = null;

  getOutfitTint(): number {
    return this.activeOutfitTint;
  }

  setOutfitTint(tint: number): void {
    this.activeOutfitTint = tint;
  }

  getActiveSideJob(): SideJobState | null {
    return this.sideJob;
  }

  addCash(
    player: PlayerState,
    amount: number,
    reason: string,
    bus: EventBus,
  ): void {
    if (amount === 0) return;
    player.cash = Math.max(0, player.cash + Math.round(amount));
    bus.emit("economy:cashChanged", {
      cash: player.cash,
      delta: Math.round(amount),
      reason,
    });
  }

  spendCash(
    player: PlayerState,
    amount: number,
    reason: string,
    bus: EventBus,
  ): boolean {
    if (amount < 0 || player.cash < amount) return false;
    player.cash -= amount;
    bus.emit("economy:cashChanged", {
      cash: player.cash,
      delta: -amount,
      reason,
    });
    return true;
  }

  addReputation(player: PlayerState, delta: number, bus: EventBus): void {
    const prev = player.reputation;
    player.reputation = clamp(Math.round(player.reputation + delta), 0, 100);
    if (player.reputation !== prev) {
      bus.emit("economy:reputationChanged", {
        reputation: player.reputation,
        delta: player.reputation - prev,
      });
    }
  }

  getUnlockedDistricts(reputation: number): DistrictId[] {
    const reqs = balanceData.economy.districtUnlockRep as Record<
      DistrictId,
      number
    >;
    return (Object.keys(reqs) as DistrictId[]).filter(
      (d) => reputation >= reqs[d],
    );
  }

  isDistrictUnlocked(district: DistrictId, reputation: number): boolean {
    const reqs = balanceData.economy.districtUnlockRep as Record<
      DistrictId,
      number
    >;
    return reputation >= (reqs[district] ?? 0);
  }

  getUnlockedVehicles(reputation: number): VehicleKind[] {
    const reqs = balanceData.economy.vehicleUnlockRep as Record<
      VehicleKind,
      number
    >;
    return (Object.keys(reqs) as VehicleKind[]).filter(
      (k) => reputation >= reqs[k],
    );
  }

  buyShopItem(
    shopId: string,
    itemId: string,
    player: PlayerState,
    combat: CombatSystem,
    traffic: TrafficSystem,
    bus: EventBus,
  ): { ok: boolean; message: string } {
    const shop = SHOPS[shopId];
    const item = shop?.items.find((i) => i.id === itemId);
    if (!item) return { ok: false, message: "Item not found." };

    if (item.kind === "repair" || item.kind === "respray") {
      if (player.vehicleId === null) {
        return { ok: false, message: "Drive a vehicle to Pay & Spray first." };
      }
      const veh = findVehicleById(traffic.pool.active, player.vehicleId);
      if (!veh) return { ok: false, message: "Vehicle not found." };
      if (!this.spendCash(player, item.price, item.id, bus)) {
        return { ok: false, message: `Need $${item.price}.` };
      }
      repairVehicle(veh);
      if (item.kind === "respray" && player.wantedStars > 0) {
        const prev = player.wantedStars;
        player.wantedStars = Math.max(0, player.wantedStars - 2);
        bus.emit("wanted:changed", {
          stars: player.wantedStars,
          previousStars: prev,
          reason: "respray",
        });
      }
      bus.emit("audio:play", { key: "pickup" });
      return { ok: true, message: `${item.label} complete!` };
    }

    if (!this.spendCash(player, item.price, item.id, bus)) {
      return { ok: false, message: `Need $${item.price}.` };
    }

    if (item.kind === "weapon") {
      combat.giveOrRefillWeapon(player, item.targetId);
      bus.emit("audio:play", { key: "pickup" });
      return { ok: true, message: `Equipped ${item.label}.` };
    }

    if (item.kind === "ammo") {
      const slot = player.weapons[player.activeWeaponIndex];
      if (!slot || slot.id === "melee") {
        // Refill pistol or first ranged weapon
        const ranged = player.weapons.find((w) => w.id !== "melee");
        if (ranged) combat.giveOrRefillWeapon(player, ranged.id, 36);
      } else {
        combat.giveOrRefillWeapon(player, slot.id, 40);
      }
      bus.emit("audio:play", { key: "pickup" });
      return { ok: true, message: "Ammo refilled!" };
    }

    if (item.kind === "medkit") {
      player.medkits++;
      bus.emit("audio:play", { key: "pickup" });
      return { ok: true, message: `Medkits: ${player.medkits}` };
    }

    if (item.kind === "cosmetic") {
      if (item.tint) {
        this.activeOutfitTint = Number(item.tint);
      }
      if (!this.ownedCosmetics.has(item.targetId) && item.repBonus) {
        this.ownedCosmetics.add(item.targetId);
        this.addReputation(player, item.repBonus, bus);
      }
      bus.emit("audio:play", { key: "pickup" });
      return { ok: true, message: `Wearing ${item.label}.` };
    }

    return { ok: false, message: "Unsupported purchase." };
  }

  sellVehicleAtChopShop(
    player: PlayerState,
    traffic: TrafficSystem,
    bus: EventBus,
  ): { ok: boolean; payout: number; message: string } {
    if (player.vehicleId === null) {
      return {
        ok: false,
        payout: 0,
        message: "Bring a stolen vehicle to sell.",
      };
    }
    const veh = findVehicleById(traffic.pool.active, player.vehicleId);
    if (!veh) return { ok: false, payout: 0, message: "No active vehicle." };
    const spec = getVehicleSpec(veh.kind);
    if (spec.chopValue <= 0) {
      return {
        ok: false,
        payout: 0,
        message: "Chop Shop will not touch police vehicles!",
      };
    }

    const hpFactor = Math.max(0.3, veh.hp / Math.max(1, veh.maxHp));
    const payout = Math.round(
      spec.chopValue * balanceData.economy.chopShopMultiplier * hpFactor,
    );
    player.vehicleId = null;
    player.vx = 0;
    player.vy = 0;
    player.y += 28;
    traffic.pool.release(veh);

    this.addCash(player, payout, "chop_shop", bus);
    this.addReputation(player, balanceData.economy.chopShopRepGain, bus);
    bus.emit("audio:play", { key: "pickup" });
    return { ok: true, payout, message: `Sold ${spec.label} for $${payout}!` };
  }

  startSideJob(
    kind: "delivery" | "taxi",
    player: PlayerState,
    grid: WorldGrid,
  ): SideJobState {
    const pTx = Math.floor(player.x / TILE_SIZE);
    const pTy = Math.floor(player.y / TILE_SIZE);
    let destTx = pTx + 24;
    let destTy = pTy + 16;

    for (let i = 0; i < 40; i++) {
      const tx = clamp(pTx + this.rng.int(-40, 40), 10, grid.widthTiles - 12);
      const ty = clamp(pTy + this.rng.int(-40, 40), 10, grid.heightTiles - 12);
      const dist = Math.hypot(tx - pTx, ty - pTy);
      if (
        dist >= 20 &&
        dist <= 45 &&
        (grid.isRoadTile(tx, ty) || grid.isSidewalkTile(tx, ty))
      ) {
        destTx = tx;
        destTy = ty;
        break;
      }
    }

    const rewardCash =
      kind === "delivery"
        ? balanceData.economy.deliveryReward
        : balanceData.economy.taxiReward;
    this.sideJob = {
      kind,
      targetX: tileToWorldCenter(destTx),
      targetY: tileToWorldCenter(destTy),
      timeRemainingSec: 65,
      rewardCash,
      label:
        kind === "delivery" ? "Side Job: Courier Drop" : "Side Job: Taxi Fare",
    };
    return this.sideJob;
  }

  updateSideJob(dt: number, player: PlayerState, bus: EventBus): void {
    if (!this.sideJob) return;
    this.sideJob.timeRemainingSec -= dt;
    if (this.sideJob.timeRemainingSec <= 0) {
      this.sideJob = null;
      bus.emit("ui:toast", { text: "Side job expired!", tone: "warn" });
      return;
    }

    const d = Math.hypot(
      player.x - this.sideJob.targetX,
      player.y - this.sideJob.targetY,
    );
    const requiresVehicle = this.sideJob.kind === "taxi";
    if (
      d <= 2.5 * TILE_SIZE &&
      (!requiresVehicle || player.vehicleId !== null)
    ) {
      const reward = this.sideJob.rewardCash;
      const kindLabel =
        this.sideJob.kind === "delivery" ? "Delivery" : "Taxi fare";
      this.sideJob = null;
      this.addCash(player, reward, "side_job", bus);
      this.addReputation(player, 2, bus);
      bus.emit("audio:play", { key: "mission_complete" });
      bus.emit("ui:toast", {
        text: `${kindLabel} complete! +$${reward}`,
        tone: "success",
      });
    }
  }
}
