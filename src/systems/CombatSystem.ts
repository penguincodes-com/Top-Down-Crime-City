import weaponsData from "../../data/weapons.json";
import type { EventBus } from "../core/EventBus.ts";
import type { InputSnapshot } from "../core/InputManager.ts";
import {
  createEmptyProjectile,
  resetProjectile,
  type EffectParticle,
  type ProjectileState,
  type WeaponSpec,
} from "../entities/ProjectileState.ts";
import type { PlayerState } from "../entities/types.ts";
import { angleDiff, distance, TILE_SIZE, worldToTile } from "../utils/math.ts";
import { ObjectPool } from "../utils/pool.ts";
import { SeededRandom } from "../utils/random.ts";
import type { WorldGrid } from "../world/WorldGrid.ts";
import type { PedestrianSystem } from "./PedestrianSystem.ts";
import type { TrafficSystem } from "./TrafficSystem.ts";

const WEAPONS = weaponsData as Record<string, WeaponSpec>;

export function getWeaponSpec(id: string): WeaponSpec {
  const spec = WEAPONS[id];
  if (!spec) throw new Error(`Unknown weapon id: ${id}`);
  return spec;
}

export interface CombatTarget {
  id: number;
  x: number;
  y: number;
  radius: number;
  hp: number;
  isPolice: boolean;
  onHit: (damage: number, knockVx: number, knockVy: number) => void;
}

export class CombatSystem {
  readonly maxProjectiles = 64;
  readonly projectiles = new ObjectPool<ProjectileState>(
    createEmptyProjectile,
    resetProjectile,
    this.maxProjectiles,
  );
  readonly effects: EffectParticle[] = [];
  private readonly rng = new SeededRandom("combat-v1");
  private nextProjId = 5000;
  private attackAnimTimer = 0;

  updatePlayerCombat(
    player: PlayerState,
    input: InputSnapshot,
    aimWorldX: number | null,
    aimWorldY: number | null,
    peds: PedestrianSystem,
    bus: EventBus,
    extraTargets: CombatTarget[] = [],
    dt = 1 / 60,
  ): void {
    // Tick timers on all weapon slots
    for (const slot of player.weapons) {
      if (slot.cooldownTimer > 0)
        slot.cooldownTimer = Math.max(0, slot.cooldownTimer - dt);
      if (slot.reloadTimer > 0) {
        slot.reloadTimer = Math.max(0, slot.reloadTimer - dt);
        if (slot.reloadTimer === 0) {
          this.finishReload(slot);
        }
      }
    }

    if (this.attackAnimTimer > 0) {
      this.attackAnimTimer = Math.max(0, this.attackAnimTimer - dt);
      if (this.attackAnimTimer > 0) {
        player.anim = "attack";
      }
    }

    // Medkit use (H)
    if (
      input.useMedkitPressed &&
      player.medkits > 0 &&
      player.hp < player.maxHp &&
      player.hp > 0
    ) {
      player.medkits--;
      player.hp = Math.min(player.maxHp, player.hp + 50);
      bus.emit("audio:play", { key: "pickup" });
      bus.emit("ui:toast", { text: "Used Medkit (+50 HP)", tone: "success" });
    }

    // Switch weapons (Q / mouse wheel)
    if (player.weapons.length > 1) {
      if (input.nextWeaponPressed || input.wheelDeltaY > 0) {
        player.activeWeaponIndex =
          (player.activeWeaponIndex + 1) % player.weapons.length;
      } else if (input.prevWeaponPressed || input.wheelDeltaY < 0) {
        player.activeWeaponIndex =
          (player.activeWeaponIndex - 1 + player.weapons.length) %
          player.weapons.length;
      }
    }

    // Cannot shoot/melee while driving or knocked down
    if (
      player.vehicleId !== null ||
      player.knockedDownTimer > 0 ||
      player.hp <= 0
    )
      return;

    // Aim toward mouse cursor when active & non-touch
    if (aimWorldX !== null && aimWorldY !== null && !input.usingTouch) {
      player.aimAngle = Math.atan2(aimWorldY - player.y, aimWorldX - player.x);
    }

    const activeSlot = player.weapons[player.activeWeaponIndex];
    if (!activeSlot) return;
    const spec = getWeaponSpec(activeSlot.id);

    // Manual reload (R)
    if (
      input.reloadPressed &&
      spec.kind !== "melee" &&
      activeSlot.reloadTimer <= 0 &&
      activeSlot.ammoInMag < spec.magSize &&
      activeSlot.reserveAmmo > 0
    ) {
      activeSlot.reloadTimer = spec.reloadSec;
      return;
    }

    const wantsFire = spec.automatic ? input.attackHeld : input.attackPressed;
    if (
      !wantsFire ||
      activeSlot.cooldownTimer > 0 ||
      activeSlot.reloadTimer > 0
    )
      return;

    if (spec.kind === "melee") {
      activeSlot.cooldownTimer = spec.cooldownSec;
      this.attackAnimTimer = 0.2;
      player.anim = "attack";
      this.performMelee(player, spec, peds, extraTargets, bus);
      return;
    }

    if (activeSlot.ammoInMag <= 0) {
      if (activeSlot.reserveAmmo > 0) {
        activeSlot.reloadTimer = spec.reloadSec;
      }
      return;
    }

    activeSlot.ammoInMag--;
    activeSlot.cooldownTimer = spec.cooldownSec;
    this.attackAnimTimer = 0.16;
    player.anim = "attack";

    for (let i = 0; i < spec.pellets; i++) {
      const spread = (this.rng.next() * 2 - 1) * spec.spreadRad;
      const angle = player.aimAngle + spread;
      this.spawnProjectile({
        weaponId: spec.id,
        isThrowable: spec.kind === "throwable",
        fromPlayer: true,
        ownerId: player.id,
        x: player.x + Math.cos(angle) * 16,
        y: player.y + Math.sin(angle) * 16,
        angle,
        speed: spec.projectileSpeedPx,
        damage: spec.damage,
        rangePx: spec.rangePx,
      });
    }

    this.spawnEffect(
      "muzzle_flash",
      player.x + Math.cos(player.aimAngle) * 20,
      player.y + Math.sin(player.aimAngle) * 20,
      0.08,
      1,
    );
    peds.alertGunfire(player.x, player.y, 6);
    bus.emit("weapon:fired", {
      weaponId: spec.id,
      x: player.x,
      y: player.y,
      angle: player.aimAngle,
      isPlayer: true,
    });
    bus.emit("crime:committed", {
      type: "public_shooting",
      x: player.x,
      y: player.y,
      perpetratorIsPlayer: true,
    });

    if (activeSlot.ammoInMag === 0 && activeSlot.reserveAmmo > 0) {
      activeSlot.reloadTimer = spec.reloadSec;
    }
  }

  spawnProjectile(opts: {
    weaponId: string;
    isThrowable?: boolean;
    fromPlayer: boolean;
    ownerId: number;
    x: number;
    y: number;
    angle: number;
    speed: number;
    damage: number;
    rangePx: number;
  }): ProjectileState | null {
    if (this.projectiles.activeCount >= this.maxProjectiles) return null;
    const p = this.projectiles.acquire();
    p.id = this.nextProjId++;
    p.active = true;
    p.weaponId = opts.weaponId;
    p.isThrowable = Boolean(opts.isThrowable);
    p.fromPlayer = opts.fromPlayer;
    p.ownerId = opts.ownerId;
    p.x = opts.x;
    p.y = opts.y;
    p.angle = opts.angle;
    p.vx = Math.cos(opts.angle) * opts.speed;
    p.vy = Math.sin(opts.angle) * opts.speed;
    p.damage = opts.damage;
    p.remainingRangePx = opts.rangePx;
    p.fuseTimer = opts.isThrowable ? 1.15 : 0;
    p.explosionRadiusPx = opts.isThrowable ? 3 * TILE_SIZE : 0;
    return p;
  }

  spawnEffect(
    kind: "muzzle_flash" | "smoke_puff",
    x: number,
    y: number,
    life: number,
    scale = 1,
    vx = 0,
    vy = -12,
  ): void {
    if (this.effects.length >= 96) {
      this.effects.shift();
    }
    this.effects.push({ kind, x, y, vx, vy, life, maxLife: life, scale });
  }

  updateProjectilesAndEffects(
    dt: number,
    grid: WorldGrid,
    player: PlayerState,
    peds: PedestrianSystem,
    traffic: TrafficSystem,
    extraTargets: CombatTarget[],
    bus: EventBus,
  ): void {
    // Update effects
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const fx = this.effects[i]!;
      fx.life -= dt;
      fx.x += fx.vx * dt;
      fx.y += fx.vy * dt;
      if (fx.life <= 0) {
        this.effects.splice(i, 1);
      }
    }

    // Smoke puffs on 0 HP vehicles
    for (const v of traffic.pool.active) {
      if (v.hp <= 0) {
        v.smokeTimer += dt;
        if (v.smokeTimer >= 0.25) {
          v.smokeTimer = 0;
          this.spawnEffect("smoke_puff", v.x, v.y, 0.7, 1.1);
        }
      }
    }

    // Update projectiles
    for (const proj of this.projectiles.active) {
      const stepDist = Math.hypot(proj.vx, proj.vy) * dt;
      proj.x += proj.vx * dt;
      proj.y += proj.vy * dt;
      proj.remainingRangePx -= stepDist;

      if (proj.isThrowable) {
        proj.fuseTimer -= dt;
        proj.vx *= 0.96;
        proj.vy *= 0.96;
        if (
          grid.isSolidTile(worldToTile(proj.x), worldToTile(proj.y)) ||
          proj.fuseTimer <= 0 ||
          proj.remainingRangePx <= 0
        ) {
          this.detonateExplosion(
            proj,
            player,
            peds,
            traffic,
            extraTargets,
            bus,
          );
          this.projectiles.release(proj);
        }
        continue;
      }

      if (
        proj.remainingRangePx <= 0 ||
        grid.isSolidTile(worldToTile(proj.x), worldToTile(proj.y))
      ) {
        this.projectiles.release(proj);
        continue;
      }

      let hit = false;

      // Check player hit (enemy bullets)
      if (!proj.fromPlayer && player.vehicleId === null && player.hp > 0) {
        if (distance(proj.x, proj.y, player.x, player.y) < 14) {
          player.hp = Math.max(0, player.hp - proj.damage);
          player.timeSinceDamage = 0;
          bus.emit("player:damaged", {
            amount: proj.damage,
            hp: player.hp,
            source: "gunfire",
          });
          hit = true;
        }
      }

      // Check pedestrians
      if (!hit && proj.fromPlayer) {
        for (const ped of peds.pool.active) {
          if (ped.hp <= 0) continue;
          if (distance(proj.x, proj.y, ped.x, ped.y) < 14) {
            ped.hp = Math.max(0, ped.hp - proj.damage);
            peds.knockDown(ped, 3);
            bus.emit("crime:committed", {
              type: ped.hp <= 0 ? "kill_civilian" : "attack_civilian",
              x: ped.x,
              y: ped.y,
              perpetratorIsPlayer: true,
            });
            hit = true;
            break;
          }
        }
      }

      // Check extra targets (police/mission targets)
      if (!hit && proj.fromPlayer) {
        for (const tgt of extraTargets) {
          if (tgt.hp <= 0) continue;
          if (distance(proj.x, proj.y, tgt.x, tgt.y) < tgt.radius) {
            tgt.onHit(
              proj.damage,
              Math.cos(proj.angle) * 40,
              Math.sin(proj.angle) * 40,
            );
            if (tgt.isPolice) {
              bus.emit("crime:committed", {
                type: "attack_police",
                x: tgt.x,
                y: tgt.y,
                perpetratorIsPlayer: true,
              });
            }
            hit = true;
            break;
          }
        }
      }

      // Check vehicles
      if (!hit) {
        for (const veh of traffic.pool.active) {
          if (veh.id === player.vehicleId && proj.fromPlayer) continue;
          const rad = Math.max(veh.width, veh.height) * 0.42;
          if (distance(proj.x, proj.y, veh.x, veh.y) < rad) {
            veh.hp = Math.max(0, veh.hp - Math.round(proj.damage * 0.65));
            if (proj.fromPlayer && veh.isPolice) {
              bus.emit("crime:committed", {
                type: "attack_police",
                x: veh.x,
                y: veh.y,
                perpetratorIsPlayer: true,
              });
            }
            hit = true;
            break;
          }
        }
      }

      if (hit) {
        this.projectiles.release(proj);
      }
    }
  }

  giveOrRefillWeapon(
    player: PlayerState,
    weaponId: string,
    ammoAmount = 0,
  ): void {
    const spec = getWeaponSpec(weaponId);
    const existing = player.weapons.find((w) => w.id === weaponId);
    if (existing) {
      existing.reserveAmmo += ammoAmount > 0 ? ammoAmount : spec.magSize * 2;
      return;
    }
    player.weapons.push({
      id: weaponId,
      ammoInMag: spec.magSize,
      reserveAmmo: ammoAmount > 0 ? ammoAmount : spec.magSize * 2,
      reloadTimer: 0,
      cooldownTimer: 0,
    });
  }

  private finishReload(slot: {
    id: string;
    ammoInMag: number;
    reserveAmmo: number;
  }): void {
    const spec = getWeaponSpec(slot.id);
    const needed = Math.max(0, spec.magSize - slot.ammoInMag);
    const take = Math.min(needed, slot.reserveAmmo);
    slot.ammoInMag += take;
    slot.reserveAmmo -= take;
  }

  private performMelee(
    player: PlayerState,
    spec: WeaponSpec,
    peds: PedestrianSystem,
    extraTargets: CombatTarget[],
    bus: EventBus,
  ): void {
    bus.emit("weapon:melee", {
      weaponId: spec.id,
      x: player.x,
      y: player.y,
      angle: player.aimAngle,
      isPlayer: true,
    });

    for (const ped of peds.pool.active) {
      if (ped.hp <= 0) continue;
      const d = distance(player.x, player.y, ped.x, ped.y);
      if (d > spec.rangePx) continue;
      const ang = Math.atan2(ped.y - player.y, ped.x - player.x);
      if (Math.abs(angleDiff(player.aimAngle, ang)) <= spec.spreadRad) {
        ped.hp = Math.max(0, ped.hp - spec.damage);
        peds.knockDown(ped, 3);
        bus.emit("crime:committed", {
          type: ped.hp <= 0 ? "kill_civilian" : "attack_civilian",
          x: ped.x,
          y: ped.y,
          perpetratorIsPlayer: true,
        });
      }
    }

    for (const tgt of extraTargets) {
      if (tgt.hp <= 0) continue;
      const d = distance(player.x, player.y, tgt.x, tgt.y);
      if (d > spec.rangePx + tgt.radius * 0.5) continue;
      const ang = Math.atan2(tgt.y - player.y, tgt.x - player.x);
      if (Math.abs(angleDiff(player.aimAngle, ang)) <= spec.spreadRad) {
        tgt.onHit(spec.damage, Math.cos(ang) * 60, Math.sin(ang) * 60);
        if (tgt.isPolice) {
          bus.emit("crime:committed", {
            type: "attack_police",
            x: tgt.x,
            y: tgt.y,
            perpetratorIsPlayer: true,
          });
        }
      }
    }
  }

  private detonateExplosion(
    proj: ProjectileState,
    player: PlayerState,
    peds: PedestrianSystem,
    traffic: TrafficSystem,
    extraTargets: CombatTarget[],
    bus: EventBus,
  ): void {
    const r = proj.explosionRadiusPx;
    this.spawnEffect("muzzle_flash", proj.x, proj.y, 0.25, 3.0, 0, 0);
    this.spawnEffect("smoke_puff", proj.x, proj.y, 0.9, 2.2, 0, -18);
    peds.alertGunfire(proj.x, proj.y, 10);

    for (const ped of peds.pool.active) {
      const d = distance(proj.x, proj.y, ped.x, ped.y);
      if (d <= r) {
        ped.hp = Math.max(0, ped.hp - proj.damage);
        peds.knockDown(ped, 3);
        bus.emit("crime:committed", {
          type: ped.hp <= 0 ? "kill_civilian" : "attack_civilian",
          x: ped.x,
          y: ped.y,
          perpetratorIsPlayer: true,
        });
      }
    }
    for (const tgt of extraTargets) {
      const d = distance(proj.x, proj.y, tgt.x, tgt.y);
      if (d <= r) {
        tgt.onHit(proj.damage, 0, 0);
        if (tgt.isPolice) {
          bus.emit("crime:committed", {
            type: "attack_police",
            x: tgt.x,
            y: tgt.y,
            perpetratorIsPlayer: true,
          });
        }
      }
    }
    for (const veh of traffic.pool.active) {
      if (distance(proj.x, proj.y, veh.x, veh.y) <= r) {
        veh.hp = Math.max(0, veh.hp - proj.damage);
      }
    }
    const pDist = distance(proj.x, proj.y, player.x, player.y);
    if (pDist <= r * 0.85 && player.vehicleId === null) {
      const dmg = Math.round(proj.damage * 0.5);
      player.hp = Math.max(0, player.hp - dmg);
      player.timeSinceDamage = 0;
      bus.emit("player:damaged", {
        amount: dmg,
        hp: player.hp,
        source: "explosion",
      });
    }
  }
}
