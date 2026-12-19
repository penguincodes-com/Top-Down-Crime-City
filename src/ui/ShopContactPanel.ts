import type { EventBus } from "../core/EventBus.ts";
import type { PlayerState } from "../entities/types.ts";
import type { MissionRunner } from "../missions/MissionRunner.ts";
import type { CombatSystem } from "../systems/CombatSystem.ts";
import { getShopDef, type EconomySystem } from "../systems/EconomySystem.ts";
import {
  getVehicleSpec,
  type TrafficSystem,
} from "../systems/TrafficSystem.ts";
import type { GarageStorage } from "../systems/VehicleSystem.ts";
import { findVehicleById } from "../systems/VehicleSystem.ts";
import type { WorldGrid } from "../world/WorldGrid.ts";

export class ShopContactPanel {
  private readonly root: HTMLDivElement;
  private isOpen = false;
  private mode: "missions" | "shop" | "garage" = "missions";
  private activeShopId = "shop_weapons";
  private garageSpawnPos: { x: number; y: number } = { x: 0, y: 0 };

  constructor(parent: HTMLElement) {
    this.root = document.createElement("div");
    this.root.id = "panel-modal";
    this.root.className = "modal-panel ui-interactive hidden";
    parent.appendChild(this.root);
  }

  getIsOpen(): boolean {
    return this.isOpen;
  }

  close(): void {
    this.isOpen = false;
    this.root.classList.add("hidden");
  }

  openMissions(
    player: PlayerState,
    missions: MissionRunner,
    economy: EconomySystem,
    grid: WorldGrid,
    bus: EventBus,
  ): void {
    this.mode = "missions";
    this.isOpen = true;
    this.renderMissions(player, missions, economy, grid, bus);
    this.root.classList.remove("hidden");
  }

  openShop(
    shopId: string,
    player: PlayerState,
    combat: CombatSystem,
    economy: EconomySystem,
    traffic: TrafficSystem,
    bus: EventBus,
  ): void {
    this.mode = "shop";
    this.activeShopId = shopId;
    this.isOpen = true;
    this.renderShop(shopId, player, combat, economy, traffic, bus);
    this.root.classList.remove("hidden");
  }

  openGarage(
    spawnX: number,
    spawnY: number,
    player: PlayerState,
    garage: GarageStorage,
    traffic: TrafficSystem,
    bus: EventBus,
  ): void {
    this.mode = "garage";
    this.garageSpawnPos = { x: spawnX, y: spawnY };
    this.isOpen = true;
    this.renderGarage(player, garage, traffic, bus);
    this.root.classList.remove("hidden");
  }

  private renderMissions(
    player: PlayerState,
    missions: MissionRunner,
    economy: EconomySystem,
    grid: WorldGrid,
    bus: EventBus,
  ): void {
    const unlocked = economy.getUnlockedDistricts(player.reputation).join(", ");
    const lastFail = missions.getLastFailure();
    const catalog = missions.getCatalog(player.reputation);

    const rows = catalog
      .map(({ def, status, lockReason }) => {
        let actionHtml = "";
        if (status === "active") {
          actionHtml = `<button class="btn-danger" data-abort="${def.id}">Abort</button>`;
        } else if (status === "completed") {
          actionHtml = `<button class="btn-secondary" data-start="${def.id}">Replay</button>`;
        } else if (status === "locked") {
          actionHtml = `<span class="badge-locked">${lockReason}</span>`;
        } else {
          actionHtml = `<button class="btn-primary" data-start="${def.id}">Accept</button>`;
        }
        return `
          <div class="panel-item">
            <div>
              <strong>${def.title}</strong> <span class="muted">(${def.giver} · ${def.district})</span>
              <div class="muted">${def.description}</div>
              <div class="reward-line">Reward: $${def.reward.cash} · +${def.reward.reputation} Rep</div>
            </div>
            <div>${actionHtml}</div>
          </div>`;
      })
      .join("");

    const failBanner = lastFail
      ? `<div class="fail-banner">
           <span>Last failed: <strong>${lastFail.title}</strong> — ${lastFail.reason}</span>
           <button class="btn-primary" id="btn-retry-mission">Retry</button>
         </div>`
      : "";

    this.root.innerHTML = `
      <div class="panel-header">
        <div>
          <h2>Contacts &amp; Missions</h2>
          <div class="muted">Reputation: ${player.reputation}/100 · Unlocked: ${unlocked}</div>
        </div>
        <button class="btn-close" id="btn-panel-close">Close</button>
      </div>
      ${failBanner}
      <div class="side-jobs-bar">
        <button class="btn-secondary" id="btn-job-delivery">Start Courier Run ($280)</button>
        <button class="btn-secondary" id="btn-job-taxi">Start Taxi Fare ($240)</button>
      </div>
      <div class="panel-list">${rows}</div>
    `;

    this.root
      .querySelector("#btn-panel-close")
      ?.addEventListener("click", () => this.close());
    this.root
      .querySelector("#btn-retry-mission")
      ?.addEventListener("click", () => {
        missions.retryLastFailed(player, bus);
        this.close();
      });
    this.root
      .querySelector("#btn-job-delivery")
      ?.addEventListener("click", () => {
        economy.startSideJob("delivery", player, grid);
        bus.emit("ui:toast", {
          text: "Courier drop marked on radar!",
          tone: "info",
        });
        this.close();
      });
    this.root.querySelector("#btn-job-taxi")?.addEventListener("click", () => {
      economy.startSideJob("taxi", player, grid);
      bus.emit("ui:toast", {
        text: "Taxi destination marked! Drive there!",
        tone: "info",
      });
      this.close();
    });

    this.root
      .querySelectorAll<HTMLButtonElement>("[data-start]")
      .forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = btn.dataset.start;
          if (!id) return;
          missions.startMission(id, player, bus);
          this.close();
        });
      });
    this.root
      .querySelectorAll<HTMLButtonElement>("[data-abort]")
      .forEach((btn) => {
        btn.addEventListener("click", () => {
          missions.failActiveMission("Aborted by player", bus);
          this.renderMissions(player, missions, economy, grid, bus);
        });
      });
  }

  private renderShop(
    shopId: string,
    player: PlayerState,
    combat: CombatSystem,
    economy: EconomySystem,
    traffic: TrafficSystem,
    bus: EventBus,
  ): void {
    const shop = getShopDef(shopId);
    if (!shop) {
      this.close();
      return;
    }

    const rows = shop.items
      .map(
        (item) => `
      <div class="panel-item">
        <div>
          <strong>${item.label}</strong>
          <div class="muted">${item.description}</div>
        </div>
        <button class="btn-primary" data-buy="${item.id}" ${player.cash < item.price ? "disabled" : ""}>
          $${item.price}
        </button>
      </div>`,
      )
      .join("");

    this.root.innerHTML = `
      <div class="panel-header">
        <div>
          <h2>${shop.title}</h2>
          <div class="muted">Cash: $${player.cash} · Rep: ${player.reputation}</div>
        </div>
        <button class="btn-close" id="btn-panel-close">Close</button>
      </div>
      <div class="panel-list">${rows}</div>
    `;

    this.root
      .querySelector("#btn-panel-close")
      ?.addEventListener("click", () => this.close());
    this.root
      .querySelectorAll<HTMLButtonElement>("[data-buy]")
      .forEach((btn) => {
        btn.addEventListener("click", () => {
          const itemId = btn.dataset.buy;
          if (!itemId) return;
          const res = economy.buyShopItem(
            shopId,
            itemId,
            player,
            combat,
            traffic,
            bus,
          );
          bus.emit("ui:toast", {
            text: res.message,
            tone: res.ok ? "success" : "warn",
          });
          this.renderShop(shopId, player, combat, economy, traffic, bus);
        });
      });
  }

  private renderGarage(
    player: PlayerState,
    garage: GarageStorage,
    traffic: TrafficSystem,
    bus: EventBus,
  ): void {
    const stored = garage.getStored();
    const curVeh =
      player.vehicleId !== null
        ? findVehicleById(traffic.pool.active, player.vehicleId)
        : undefined;

    const storeBtn = curVeh
      ? `<button class="btn-primary" id="btn-store-car" ${stored.length >= garage.maxSlots ? "disabled" : ""}>
           Store Current ${getVehicleSpec(curVeh.kind).label} (${stored.length}/${garage.maxSlots})
         </button>`
      : `<div class="muted">Drive a vehicle onto the pad to store it here.</div>`;

    const rows =
      stored.length === 0
        ? `<div class="muted">Garage is empty (0/${garage.maxSlots} slots used).</div>`
        : stored
            .map(
              (sv, idx) => `
            <div class="panel-item">
              <div>
                <strong>${getVehicleSpec(sv.kind).label}</strong>
                <div class="muted">HP: ${Math.round(sv.hp)}</div>
              </div>
              <button class="btn-primary" data-retrieve="${idx}">Retrieve</button>
            </div>`,
            )
            .join("");

    this.root.innerHTML = `
      <div class="panel-header">
        <div>
          <h2>Lockup Garage (${stored.length}/${garage.maxSlots})</h2>
          <div class="muted">Store up to 3 vehicles safely</div>
        </div>
        <button class="btn-close" id="btn-panel-close">Close</button>
      </div>
      <div class="side-jobs-bar">${storeBtn}</div>
      <div class="panel-list">${rows}</div>
    `;

    this.root
      .querySelector("#btn-panel-close")
      ?.addEventListener("click", () => this.close());
    this.root.querySelector("#btn-store-car")?.addEventListener("click", () => {
      if (!curVeh) return;
      if (garage.storeVehicle(curVeh.kind, curVeh.hp)) {
        player.vehicleId = null;
        player.vx = 0;
        player.vy = 0;
        traffic.pool.release(curVeh);
        bus.emit("audio:play", { key: "pickup" });
        bus.emit("save:requested", { reason: "garage" });
        bus.emit("ui:toast", {
          text: "Vehicle stored in garage!",
          tone: "success",
        });
      }
      this.renderGarage(player, garage, traffic, bus);
    });

    this.root
      .querySelectorAll<HTMLButtonElement>("[data-retrieve]")
      .forEach((btn) => {
        btn.addEventListener("click", () => {
          const idx = Number(btn.dataset.retrieve);
          const item = garage.retrieveVehicle(idx);
          if (!item) return;
          const spawned = traffic.spawnVehicleAt(
            item.kind,
            this.garageSpawnPos.x,
            this.garageSpawnPos.y,
            0,
            { isParked: true },
          );
          if (spawned) {
            spawned.hp = item.hp;
            bus.emit("save:requested", { reason: "garage" });
            bus.emit("ui:toast", {
              text: `Retrieved ${getVehicleSpec(item.kind).label}!`,
              tone: "success",
            });
          }
          this.close();
        });
      });
  }

  refreshIfOpen(
    player: PlayerState,
    missions: MissionRunner,
    economy: EconomySystem,
    combat: CombatSystem,
    traffic: TrafficSystem,
    garage: GarageStorage,
    grid: WorldGrid,
    bus: EventBus,
  ): void {
    if (!this.isOpen) return;
    if (this.mode === "missions")
      this.renderMissions(player, missions, economy, grid, bus);
    else if (this.mode === "shop")
      this.renderShop(this.activeShopId, player, combat, economy, traffic, bus);
    else this.renderGarage(player, garage, traffic, bus);
  }

  destroy(): void {
    this.root.remove();
  }
}
