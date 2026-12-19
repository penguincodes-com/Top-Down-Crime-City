import missionsRaw from "../../data/missions.json";
import type { EventBus } from "../core/EventBus.ts";
import type { InputSnapshot } from "../core/InputManager.ts";
import type { PlayerState } from "../entities/types.ts";
import { distance, TILE_SIZE, tileToWorldCenter } from "../utils/math.ts";
import type { WorldGrid } from "../world/WorldGrid.ts";
import type { CombatSystem, CombatTarget } from "../systems/CombatSystem.ts";
import type { EconomySystem } from "../systems/EconomySystem.ts";
import type {
  MissionDefinition,
  MissionObjectiveView,
  MissionTargetEntity,
} from "./MissionTypes.ts";

const MISSIONS = missionsRaw as MissionDefinition[];

export type MissionAvailability =
  "available" | "completed" | "locked" | "active";

export interface MissionCatalogEntry {
  def: MissionDefinition;
  status: MissionAvailability;
  lockReason?: string;
}

export class MissionRunner {
  private readonly definitions: MissionDefinition[] = MISSIONS;
  private readonly completedIds = new Set<string>();
  private activeMission: MissionDefinition | null = null;
  private stepIndex = 0;
  private timeRemainingSec: number | null = null;
  private surviveRemainingSec = 0;
  private stepInitialized = false;
  private activeTarget: MissionTargetEntity | null = null;
  private lastFailure: {
    missionId: string;
    title: string;
    reason: string;
  } | null = null;

  getDefinitions(): readonly MissionDefinition[] {
    return this.definitions;
  }

  getCompletedIds(): string[] {
    return [...this.completedIds];
  }

  setCompletedIds(ids: string[]): void {
    this.completedIds.clear();
    for (const id of ids) this.completedIds.add(id);
  }

  getActiveMission(): MissionDefinition | null {
    return this.activeMission;
  }

  getStepIndex(): number {
    return this.stepIndex;
  }

  getActiveTarget(): MissionTargetEntity | null {
    return this.activeTarget;
  }

  getLastFailure(): {
    missionId: string;
    title: string;
    reason: string;
  } | null {
    return this.lastFailure;
  }

  clearLastFailure(): void {
    this.lastFailure = null;
  }

  getCatalog(reputation: number): MissionCatalogEntry[] {
    return this.definitions.map((def) => {
      if (this.activeMission?.id === def.id) {
        return { def, status: "active" };
      }
      if (this.completedIds.has(def.id)) {
        return { def, status: "completed" };
      }
      const minRep = def.prerequisites.minReputation ?? 0;
      if (reputation < minRep) {
        return {
          def,
          status: "locked",
          lockReason: `Requires ${minRep} Reputation`,
        };
      }
      for (const reqId of def.prerequisites.completedMissions ?? []) {
        if (!this.completedIds.has(reqId)) {
          const reqMission = this.definitions.find((m) => m.id === reqId);
          return {
            def,
            status: "locked",
            lockReason: `Complete "${reqMission?.title ?? reqId}" first`,
          };
        }
      }
      return { def, status: "available" };
    });
  }

  startMission(
    missionId: string,
    player: PlayerState,
    bus: EventBus,
    ignorePrerequisites = false,
  ): { ok: boolean; reason?: string } {
    const def = this.definitions.find((m) => m.id === missionId);
    if (!def) return { ok: false, reason: "Mission not found" };

    if (!ignorePrerequisites) {
      const entry = this.getCatalog(player.reputation).find(
        (c) => c.def.id === missionId,
      );
      if (entry && entry.status === "locked") {
        return { ok: false, reason: entry.lockReason };
      }
    }

    this.activeMission = def;
    this.stepIndex = 0;
    this.stepInitialized = false;
    this.activeTarget = null;
    this.surviveRemainingSec = 0;
    this.timeRemainingSec = def.timeLimit ?? null;
    this.lastFailure = null;

    bus.emit("mission:started", { missionId: def.id, title: def.title });
    const firstStep = def.steps[0];
    if (firstStep) {
      bus.emit("mission:stepChanged", {
        missionId: def.id,
        stepIndex: 0,
        description: firstStep.label,
      });
    }
    return { ok: true };
  }

  retryLastFailed(player: PlayerState, bus: EventBus): boolean {
    if (!this.lastFailure) return false;
    const id = this.lastFailure.missionId;
    return this.startMission(id, player, bus).ok;
  }

  failActiveMission(reason: string, bus: EventBus): void {
    if (!this.activeMission) return;
    const failed = this.activeMission;
    this.lastFailure = { missionId: failed.id, title: failed.title, reason };
    this.activeMission = null;
    this.activeTarget = null;
    this.stepInitialized = false;
    this.timeRemainingSec = null;
    bus.emit("mission:failed", { missionId: failed.id, reason });
    bus.emit("audio:play", { key: "mission_failed" });
    bus.emit("ui:toast", { text: `Mission Failed: ${reason}`, tone: "danger" });
  }

  notifyArrestedOrDied(wasArrested: boolean, bus: EventBus): void {
    if (!this.activeMission) return;
    const reason = wasArrested
      ? "Busted by police during mission"
      : "Wasted during mission";
    this.failActiveMission(reason, bus);
  }

  getCombatTargets(): CombatTarget[] {
    if (!this.activeTarget || this.activeTarget.hp <= 0) return [];
    const tgt = this.activeTarget;
    return [
      {
        id: tgt.id,
        x: tgt.x,
        y: tgt.y,
        radius: 15,
        hp: tgt.hp,
        isPolice: false,
        onHit: (damage, knockVx, knockVy) => {
          tgt.hp = Math.max(0, tgt.hp - damage);
          tgt.x += knockVx * 0.1;
          tgt.y += knockVy * 0.1;
        },
      },
    ];
  }

  getObjectiveView(): MissionObjectiveView | null {
    if (!this.activeMission) return null;
    const step = this.activeMission.steps[this.stepIndex];
    if (!step) return null;

    let targetX = step.tx !== undefined ? tileToWorldCenter(step.tx) : null;
    let targetY = step.ty !== undefined ? tileToWorldCenter(step.ty) : null;
    if (step.type === "eliminateTarget" && this.activeTarget) {
      targetX = this.activeTarget.x;
      targetY = this.activeTarget.y;
    }

    const description =
      step.type === "survive"
        ? `${step.label} (${Math.ceil(this.surviveRemainingSec)}s)`
        : step.label;

    return {
      missionId: this.activeMission.id,
      title: this.activeMission.title,
      giver: this.activeMission.giver,
      stepIndex: this.stepIndex,
      totalSteps: this.activeMission.steps.length,
      description,
      targetX,
      targetY,
      timeRemainingSec: this.timeRemainingSec,
      isPickupStep: step.type === "pickUpItem",
    };
  }

  update(
    dt: number,
    player: PlayerState,
    input: InputSnapshot,
    grid: WorldGrid,
    combat: CombatSystem,
    economy: EconomySystem,
    bus: EventBus,
  ): void {
    if (!this.activeMission) return;

    if (this.timeRemainingSec !== null) {
      this.timeRemainingSec -= dt;
      if (this.timeRemainingSec <= 0) {
        this.failActiveMission("Time limit expired", bus);
        return;
      }
    }

    const step = this.activeMission.steps[this.stepIndex];
    if (!step) {
      this.completeMission(player, economy, bus);
      return;
    }

    // One-time step initialization
    if (!this.stepInitialized) {
      this.stepInitialized = true;
      if (step.grantStars && player.wantedStars < step.grantStars) {
        const prev = player.wantedStars;
        player.wantedStars = step.grantStars;
        bus.emit("wanted:changed", {
          stars: player.wantedStars,
          previousStars: prev,
          reason: "mission_trigger",
        });
      }
      if (
        step.type === "eliminateTarget" &&
        step.tx !== undefined &&
        step.ty !== undefined
      ) {
        const hp = step.hp ?? 100;
        this.activeTarget = {
          id: 9500 + this.stepIndex,
          name: step.targetName ?? "Target",
          x: tileToWorldCenter(step.tx),
          y: tileToWorldCenter(step.ty),
          hp,
          maxHp: hp,
          armed: step.armed ?? true,
          fireCooldown: 1.0,
        };
      } else if (step.type === "survive") {
        this.surviveRemainingSec = step.durationSec ?? 15;
      }
    }

    const tx = step.tx !== undefined ? tileToWorldCenter(step.tx) : player.x;
    const ty = step.ty !== undefined ? tileToWorldCenter(step.ty) : player.y;
    const radiusPx = (step.radiusTiles ?? 2.5) * TILE_SIZE;
    let stepComplete = false;

    switch (step.type) {
      case "goToLocation":
      case "pickUpItem":
      case "deliverItem": {
        if (distance(player.x, player.y, tx, ty) <= radiusPx) {
          stepComplete = true;
        }
        break;
      }
      case "driveVehicleTo": {
        if (
          player.vehicleId !== null &&
          distance(player.x, player.y, tx, ty) <= radiusPx
        ) {
          stepComplete = true;
        }
        break;
      }
      case "takePhoto": {
        if (
          distance(player.x, player.y, tx, ty) <= radiusPx &&
          (input.attackPressed || input.interactPressed)
        ) {
          bus.emit("ui:toast", { text: "Photo captured!", tone: "success" });
          stepComplete = true;
        }
        break;
      }
      case "eliminateTarget": {
        if (this.activeTarget) {
          this.updateTargetBehavior(
            this.activeTarget,
            dt,
            player,
            grid,
            combat,
            bus,
          );
          if (this.activeTarget.hp <= 0) {
            this.activeTarget = null;
            stepComplete = true;
          }
        } else {
          stepComplete = true;
        }
        break;
      }
      case "escapeWantedLevel": {
        const goalStars = step.targetStars ?? 0;
        if (player.wantedStars <= goalStars) {
          stepComplete = true;
        }
        break;
      }
      case "survive": {
        this.surviveRemainingSec = Math.max(0, this.surviveRemainingSec - dt);
        if (this.surviveRemainingSec <= 0) {
          stepComplete = true;
        }
        break;
      }
    }

    if (stepComplete) {
      this.stepIndex++;
      this.stepInitialized = false;
      if (this.stepIndex >= this.activeMission.steps.length) {
        this.completeMission(player, economy, bus);
      } else {
        const nextStep = this.activeMission.steps[this.stepIndex]!;
        bus.emit("mission:stepChanged", {
          missionId: this.activeMission.id,
          stepIndex: this.stepIndex,
          description: nextStep.label,
        });
        bus.emit("audio:play", { key: "pickup" });
      }
    }
  }

  private completeMission(
    player: PlayerState,
    economy: EconomySystem,
    bus: EventBus,
  ): void {
    if (!this.activeMission) return;
    const done = this.activeMission;
    this.completedIds.add(done.id);
    this.activeMission = null;
    this.activeTarget = null;
    this.timeRemainingSec = null;
    this.stepInitialized = false;

    economy.addCash(player, done.reward.cash, `mission:${done.id}`, bus);
    economy.addReputation(player, done.reward.reputation, bus);

    bus.emit("mission:completed", {
      missionId: done.id,
      rewardCash: done.reward.cash,
      rewardRep: done.reward.reputation,
    });
    bus.emit("audio:play", { key: "mission_complete" });
    bus.emit("ui:toast", {
      text: `Mission Passed! +$${done.reward.cash}, +${done.reward.reputation} Rep`,
      tone: "success",
    });
  }

  private updateTargetBehavior(
    tgt: MissionTargetEntity,
    dt: number,
    player: PlayerState,
    grid: WorldGrid,
    combat: CombatSystem,
    bus: EventBus,
  ): void {
    if (!tgt.armed || tgt.hp <= 0) return;
    tgt.fireCooldown -= dt;
    const d = distance(tgt.x, tgt.y, player.x, player.y);
    if (
      d <= 9 * TILE_SIZE &&
      tgt.fireCooldown <= 0 &&
      grid.hasLineOfSight(tgt.x, tgt.y, player.x, player.y)
    ) {
      tgt.fireCooldown = 1.05;
      const ang = Math.atan2(player.y - tgt.y, player.x - tgt.x);
      combat.spawnProjectile({
        weaponId: "pistol",
        fromPlayer: false,
        ownerId: tgt.id,
        x: tgt.x + Math.cos(ang) * 16,
        y: tgt.y + Math.sin(ang) * 16,
        angle: ang,
        speed: 580,
        damage: 12,
        rangePx: 320,
      });
      bus.emit("weapon:fired", {
        weaponId: "pistol",
        x: tgt.x,
        y: tgt.y,
        angle: ang,
        isPlayer: false,
      });
    }
  }
}
