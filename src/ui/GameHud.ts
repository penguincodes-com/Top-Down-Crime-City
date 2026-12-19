import type { PlayerState } from "../entities/types.ts";
import type { VehicleState } from "../entities/VehicleState.ts";
import type { MissionObjectiveView } from "../missions/MissionTypes.ts";
import type { DayNightState } from "../systems/DayNightSystem.ts";
import { getWeaponSpec } from "../systems/CombatSystem.ts";
import { pxPerSecToKmh } from "../systems/VehicleSystem.ts";
import type { SideJobState } from "../systems/EconomySystem.ts";

export class GameHud {
  private readonly root: HTMLDivElement;
  private readonly topLeft: HTMLDivElement;
  private readonly hpFill: HTMLDivElement;
  private readonly hpLabel: HTMLSpanElement;
  private readonly stamFill: HTMLDivElement;
  private readonly stamLabel: HTMLSpanElement;
  private readonly medkitBadge: HTMLDivElement;

  private readonly topCenter: HTMLDivElement;
  private readonly starsEl: HTMLDivElement;
  private readonly missionBox: HTMLDivElement;

  private readonly topRight: HTMLDivElement;
  private readonly cashEl: HTMLDivElement;
  private readonly clockEl: HTMLDivElement;

  private readonly bottomRight: HTMLDivElement;
  private readonly weaponTitleEl: HTMLDivElement;
  private readonly ammoEl: HTMLDivElement;
  private readonly vehicleBadgeEl: HTMLDivElement;

  constructor(
    parent: HTMLElement,
    onMissionsClick: () => void,
    onPauseClick: () => void,
    onCameraClick?: () => void,
  ) {
    this.root = document.createElement("div");
    this.root.id = "game-hud";
    this.root.className = "game-hud";

    // Top-left: Health & Stamina bars
    this.topLeft = document.createElement("div");
    this.topLeft.className = "hud-panel hud-top-left";
    this.topLeft.innerHTML = `
      <div class="stat-row">
        <span class="stat-name">HP</span>
        <div class="bar-track"><div class="bar-fill bar-hp"></div></div>
        <span class="stat-val" id="hud-hp-val">100</span>
      </div>
      <div class="stat-row">
        <span class="stat-name">STM</span>
        <div class="bar-track"><div class="bar-fill bar-stam"></div></div>
        <span class="stat-val" id="hud-stam-val">100</span>
      </div>
      <div class="hud-subline" id="hud-medkits">Medkits: 1 (H)</div>
    `;
    this.hpFill = this.topLeft.querySelector(".bar-hp")!;
    this.hpLabel = this.topLeft.querySelector("#hud-hp-val")!;
    this.stamFill = this.topLeft.querySelector(".bar-stam")!;
    this.stamLabel = this.topLeft.querySelector("#hud-stam-val")!;
    this.medkitBadge = this.topLeft.querySelector("#hud-medkits")!;

    // Top-center: Wanted Stars + Mission Objective
    this.topCenter = document.createElement("div");
    this.topCenter.className = "hud-top-center";
    this.starsEl = document.createElement("div");
    this.starsEl.id = "hud-wanted-stars";
    this.starsEl.className = "hud-wanted-stars";
    this.missionBox = document.createElement("div");
    this.missionBox.id = "mission-hud";
    this.missionBox.className = "hud-mission-box hidden";
    this.topCenter.appendChild(this.starsEl);
    this.topCenter.appendChild(this.missionBox);

    // Top-right: Cash + Clock/Day + Actions
    this.topRight = document.createElement("div");
    this.topRight.className = "hud-panel hud-top-right";
    this.cashEl = document.createElement("div");
    this.cashEl.id = "hud-cash";
    this.cashEl.className = "hud-cash";
    this.clockEl = document.createElement("div");
    this.clockEl.id = "hud-clock";
    this.clockEl.className = "hud-clock";
    const btnRow = document.createElement("div");
    btnRow.className = "hud-btn-row ui-interactive";
    const btnMissions = document.createElement("button");
    btnMissions.id = "btn-open-missions";
    btnMissions.className = "btn-secondary btn-sm";
    btnMissions.textContent = "Missions (J)";
    btnMissions.addEventListener("click", onMissionsClick);
    const btnPause = document.createElement("button");
    btnPause.id = "btn-open-pause";
    btnPause.className = "btn-close btn-sm";
    btnPause.textContent = "Pause (Esc)";
    btnPause.addEventListener("click", onPauseClick);
    if (onCameraClick) {
      const btnCam = document.createElement("button");
      btnCam.id = "btn-cycle-cam";
      btnCam.className = "btn-close btn-sm";
      btnCam.textContent = "Cam (V)";
      btnCam.addEventListener("click", onCameraClick);
      btnRow.appendChild(btnCam);
    }
    btnRow.appendChild(btnMissions);
    btnRow.appendChild(btnPause);
    this.topRight.appendChild(this.cashEl);
    this.topRight.appendChild(this.clockEl);
    this.topRight.appendChild(btnRow);

    // Bottom-right: Weapon + Ammo + Vehicle status
    this.bottomRight = document.createElement("div");
    this.bottomRight.className = "hud-panel hud-bottom-right";
    this.weaponTitleEl = document.createElement("div");
    this.weaponTitleEl.className = "hud-weapon-title";
    this.ammoEl = document.createElement("div");
    this.ammoEl.id = "hud-ammo";
    this.ammoEl.className = "hud-ammo";
    this.vehicleBadgeEl = document.createElement("div");
    this.vehicleBadgeEl.className = "hud-vehicle-badge hidden";
    this.bottomRight.appendChild(this.weaponTitleEl);
    this.bottomRight.appendChild(this.ammoEl);
    this.bottomRight.appendChild(this.vehicleBadgeEl);

    this.root.appendChild(this.topLeft);
    this.root.appendChild(this.topCenter);
    this.root.appendChild(this.topRight);
    this.root.appendChild(this.bottomRight);
    parent.appendChild(this.root);
  }

  setVisible(visible: boolean): void {
    this.root.classList.toggle("hidden", !visible);
  }

  update(
    player: PlayerState,
    dayNight: DayNightState,
    district: string,
    objective: MissionObjectiveView | null,
    sideJob: SideJobState | null,
    vehicle: VehicleState | undefined,
    colorblindWanted: boolean,
  ): void {
    const hpPct = Math.max(0, Math.min(100, (player.hp / player.maxHp) * 100));
    const stamPct = Math.max(
      0,
      Math.min(100, (player.stamina / player.maxStamina) * 100),
    );
    this.hpFill.style.width = `${hpPct}%`;
    this.hpLabel.textContent = `${Math.round(player.hp)}`;
    this.stamFill.style.width = `${stamPct}%`;
    this.stamLabel.textContent = `${Math.round(player.stamina)}`;
    this.medkitBadge.textContent = `Medkits: ${player.medkits} (H) · Rep ${player.reputation}`;

    // Wanted stars (supports colorblind numeric + distinct symbol mode)
    if (player.wantedStars > 0) {
      const stars =
        "★".repeat(player.wantedStars) + "☆".repeat(5 - player.wantedStars);
      if (colorblindWanted) {
        this.starsEl.innerHTML = `<span class="wanted-cb-badge">[HEAT ${player.wantedStars}/5] ${"▲".repeat(player.wantedStars)}</span>`;
      } else {
        this.starsEl.innerHTML = `<span class="wanted-active">${stars}</span>`;
      }
      this.starsEl.classList.remove("hidden");
    } else {
      this.starsEl.innerHTML = colorblindWanted
        ? `<span class="wanted-cb-clear">HEAT 0/5</span>`
        : `<span class="wanted-idle">☆☆☆☆☆</span>`;
    }

    // Mission Objective
    if (objective) {
      const timerStr =
        objective.timeRemainingSec !== null
          ? ` · ${Math.ceil(objective.timeRemainingSec)}s`
          : "";
      this.missionBox.innerHTML = `<strong>${objective.title}</strong> (${objective.stepIndex + 1}/${objective.totalSteps}${timerStr})<br>${objective.description}`;
      this.missionBox.classList.remove("hidden");
    } else if (sideJob) {
      this.missionBox.innerHTML = `<strong>${sideJob.label}</strong> (${Math.ceil(sideJob.timeRemainingSec)}s)<br>Reach destination ($${sideJob.rewardCash})`;
      this.missionBox.classList.remove("hidden");
    } else {
      this.missionBox.classList.add("hidden");
    }

    // Cash & Clock
    this.cashEl.textContent = `$${player.cash}`;
    this.clockEl.textContent = `Day ${dayNight.day} · ${dayNight.formattedTime} (${dayNight.phase.toUpperCase()}) · ${district.toUpperCase()}`;

    // Weapon & Ammo
    const slot = player.weapons[player.activeWeaponIndex];
    if (slot) {
      const spec = getWeaponSpec(slot.id);
      this.weaponTitleEl.textContent = `${spec.label} (Q)`;
      if (spec.kind === "melee") {
        this.ammoEl.textContent = "MELEE";
      } else if (slot.reloadTimer > 0) {
        this.ammoEl.textContent = "RELOADING...";
      } else {
        this.ammoEl.textContent = `${slot.ammoInMag} / ${slot.reserveAmmo}`;
      }
    }

    if (vehicle) {
      this.vehicleBadgeEl.textContent = `Vehicle: ${Math.round(pxPerSecToKmh(vehicle.speed))} km/h · HP ${Math.round(vehicle.hp)}/${vehicle.maxHp}`;
      this.vehicleBadgeEl.classList.remove("hidden");
    } else {
      this.vehicleBadgeEl.classList.add("hidden");
    }
  }

  destroy(): void {
    this.root.remove();
  }
}
