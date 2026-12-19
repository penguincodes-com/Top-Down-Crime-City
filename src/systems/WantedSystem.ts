import type { EventBus } from "../core/EventBus.ts";
import type { PedestrianState } from "../entities/PedestrianState.ts";
import type { PoliceState } from "../entities/PoliceState.ts";
import type { CrimeType, PlayerState } from "../entities/types.ts";
import { angleDiff, distance, TILE_SIZE } from "../utils/math.ts";
import type { BuildingInfo } from "../world/CityMeta.ts";
import type { WorldGrid } from "../world/WorldGrid.ts";

export interface WantedConfig {
  witnessRadiusTiles: number;
  baseCooldownSec: number;
  extraCooldownPerStarSec: number;
  arrestFinePerStar: number;
  arrestCashKeepRatio: number;
  crimeStars: Record<CrimeType, number>;
}

export interface ArrestResult {
  fine: number;
  lostCash: number;
  respawnX: number;
  respawnY: number;
  respawnLabel: string;
}

const POLICE_FOV_HALF_RAD = (45 * Math.PI) / 180; // 90 degree total cone

export class WantedSystem {
  private readonly cfg: WantedConfig;
  private outOfSightTimer = 0;
  private publicShootCooldown = 0;
  private recklessCooldown = 0;

  constructor(cfg: WantedConfig) {
    this.cfg = cfg;
  }

  getOutOfSightTimer(): number {
    return this.outOfSightTimer;
  }

  getRequiredDecayTime(stars: number): number {
    if (stars <= 0) return 0;
    return (
      this.cfg.baseCooldownSec +
      Math.max(0, stars - 1) * this.cfg.extraCooldownPerStarSec
    );
  }

  /**
   * Evaluates whether a crime is witnessed (within witnessRadius * visibilityMultiplier
   * tiles with unobstructed line of sight, plus 90-degree cone check for officers).
   * Returns true if wanted stars increased.
   */
  reportCrime(
    type: CrimeType,
    crimeX: number,
    crimeY: number,
    player: PlayerState,
    grid: WorldGrid,
    pedestrians: ReadonlySet<PedestrianState>,
    police: ReadonlySet<PoliceState>,
    visibilityMultiplier: number,
    bus: EventBus,
  ): boolean {
    if (type === "public_shooting" && this.publicShootCooldown > 0)
      return false;
    if (type === "reckless_driving" && this.recklessCooldown > 0) return false;

    const maxRangePx =
      this.cfg.witnessRadiusTiles * visibilityMultiplier * TILE_SIZE;
    let witnessed = false;

    // Check police witnesses (90 deg cone + LOS)
    for (const cop of police) {
      if (!cop.active || cop.hp <= 0) continue;
      const d = distance(cop.x, cop.y, crimeX, crimeY);
      if (
        d <= maxRangePx &&
        grid.hasLineOfSight(cop.x, cop.y, crimeX, crimeY)
      ) {
        const angToCrime = Math.atan2(crimeY - cop.y, crimeX - cop.x);
        if (
          d < 2 * TILE_SIZE ||
          Math.abs(angleDiff(cop.facingAngle, angToCrime)) <=
            POLICE_FOV_HALF_RAD
        ) {
          witnessed = true;
          break;
        }
      }
    }

    // Check civilian witnesses (radius + LOS)
    if (!witnessed) {
      for (const ped of pedestrians) {
        if (!ped.active || ped.hp <= 0 || ped.knockedDownTimer > 0) continue;
        const d = distance(ped.x, ped.y, crimeX, crimeY);
        if (
          d <= maxRangePx &&
          grid.hasLineOfSight(ped.x, ped.y, crimeX, crimeY)
        ) {
          witnessed = true;
          break;
        }
      }
    }

    if (!witnessed) return false;

    if (type === "public_shooting") this.publicShootCooldown = 3.0;
    if (type === "reckless_driving") this.recklessCooldown = 4.0;

    const prev = player.wantedStars;
    const add = this.cfg.crimeStars[type] ?? 1;
    const next = Math.min(5, prev + add);
    player.wantedStars = next;
    this.outOfSightTimer = 0;

    if (next !== prev) {
      bus.emit("wanted:changed", {
        stars: next,
        previousStars: prev,
        reason: type,
      });
      return true;
    }
    return false;
  }

  /**
   * Updates cooldown timers and decays wanted level when out of police sight.
   */
  update(
    dt: number,
    player: PlayerState,
    spottedByPolice: boolean,
    bus: EventBus,
  ): void {
    if (this.publicShootCooldown > 0)
      this.publicShootCooldown = Math.max(0, this.publicShootCooldown - dt);
    if (this.recklessCooldown > 0)
      this.recklessCooldown = Math.max(0, this.recklessCooldown - dt);

    if (player.wantedStars <= 0) {
      this.outOfSightTimer = 0;
      return;
    }

    if (spottedByPolice) {
      this.outOfSightTimer = 0;
      return;
    }

    this.outOfSightTimer += dt;
    const threshold = this.getRequiredDecayTime(player.wantedStars);
    if (this.outOfSightTimer >= threshold) {
      const prev = player.wantedStars;
      player.wantedStars = Math.max(0, prev - 1);
      this.outOfSightTimer = 0;
      bus.emit("wanted:changed", {
        stars: player.wantedStars,
        previousStars: prev,
        reason: "evaded",
      });
    }
  }

  arrestOrHospitalizePlayer(
    player: PlayerState,
    buildings: readonly BuildingInfo[],
    bus: EventBus,
    wasArrested: boolean,
  ): ArrestResult {
    const prevStars = player.wantedStars;
    const fine = wasArrested ? prevStars * this.cfg.arrestFinePerStar : 100;
    const cashAfterFine = Math.max(0, player.cash - fine);
    const nextCash = wasArrested
      ? Math.floor(cashAfterFine * this.cfg.arrestCashKeepRatio)
      : cashAfterFine;
    const lostCash = player.cash - nextCash;

    player.cash = nextCash;
    player.wantedStars = 0;
    player.hp = player.maxHp;
    player.stamina = player.maxStamina;
    player.knockedDownTimer = 0;
    player.vx = 0;
    player.vy = 0;
    player.vehicleId = null;
    this.outOfSightTimer = 0;

    // Respawn at nearest hospital or police precinct (or hospital if not arrested)
    const targetRoles = wasArrested
      ? new Set(["hospital", "police_precinct"])
      : new Set(["hospital"]);
    let bestBuilding: BuildingInfo | null = null;
    let bestDist = Infinity;
    for (const b of buildings) {
      if (!targetRoles.has(b.role)) continue;
      const bx = b.doorTile.tx * TILE_SIZE + 16;
      const by = (b.doorTile.ty + 1) * TILE_SIZE + 16;
      const d = distance(player.x, player.y, bx, by);
      if (d < bestDist) {
        bestDist = d;
        bestBuilding = b;
      }
    }

    const respawnX = bestBuilding
      ? bestBuilding.doorTile.tx * TILE_SIZE + 16
      : player.x;
    const respawnY = bestBuilding
      ? (bestBuilding.doorTile.ty + 1) * TILE_SIZE + 16
      : player.y;
    player.x = respawnX;
    player.y = respawnY;

    if (prevStars > 0) {
      bus.emit("wanted:changed", {
        stars: 0,
        previousStars: prevStars,
        reason: "arrested",
      });
    }
    if (wasArrested) {
      bus.emit("player:arrested", { fine, lostCash });
    }
    bus.emit("economy:cashChanged", {
      cash: player.cash,
      delta: -lostCash,
      reason: wasArrested ? "arrest_fine" : "hospital_bill",
    });

    return {
      fine,
      lostCash,
      respawnX,
      respawnY,
      respawnLabel: bestBuilding?.label ?? "City Hospital",
    };
  }
}
