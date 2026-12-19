import Phaser from "phaser";
import type { PedestrianState } from "../entities/PedestrianState.ts";
import type {
  EffectParticle,
  ProjectileState,
} from "../entities/ProjectileState.ts";
import type { PlayerState } from "../entities/types.ts";
import type { VehicleState } from "../entities/VehicleState.ts";
import { getVehicleSpec } from "../systems/TrafficSystem.ts";

export class EntityRenderer {
  private readonly scene: Phaser.Scene;
  private playerSprite: Phaser.GameObjects.Sprite | null = null;
  private readonly pedPool: Phaser.GameObjects.Sprite[] = [];
  private readonly vehPool: Phaser.GameObjects.Sprite[] = [];
  private readonly projPool: Phaser.GameObjects.Sprite[] = [];
  private readonly fxPool: Phaser.GameObjects.Sprite[] = [];
  private activePedSprites = 0;
  private activeVehSprites = 0;
  private activeProjSprites = 0;
  private activeFxSprites = 0;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
  }

  initPools(
    maxPeds = 120,
    maxVehicles = 40,
    maxProjectiles = 64,
    maxFx = 96,
  ): void {
    for (let i = 0; i < maxPeds; i++) {
      const s = this.scene.add.sprite(0, 0, "atlas", "civ0_down_idle_0");
      s.setDepth(8).setVisible(false);
      this.pedPool.push(s);
    }
    for (let i = 0; i < maxVehicles; i++) {
      const s = this.scene.add.sprite(0, 0, "atlas", "vehicle_sedan");
      s.setDepth(9).setVisible(false);
      this.vehPool.push(s);
    }
    for (let i = 0; i < maxProjectiles; i++) {
      const s = this.scene.add.sprite(0, 0, "atlas", "bullet");
      s.setDepth(14).setVisible(false);
      this.projPool.push(s);
    }
    for (let i = 0; i < maxFx; i++) {
      const s = this.scene.add.sprite(0, 0, "atlas", "muzzle_flash");
      s.setDepth(15).setVisible(false);
      this.fxPool.push(s);
    }
  }

  initPlayer(player: PlayerState): void {
    if (this.playerSprite) {
      this.playerSprite.destroy();
    }
    this.playerSprite = this.scene.add.sprite(
      player.x,
      player.y,
      "atlas",
      "player_down_idle_0",
    );
    this.playerSprite.setDepth(10);
  }

  syncPlayer(player: PlayerState): void {
    if (!this.playerSprite) return;
    this.playerSprite.setPosition(player.x, player.y);
    this.playerSprite.setVisible(player.vehicleId === null);
    this.playerSprite.setRotation(
      player.knockedDownTimer > 0 ? Math.PI * 0.5 : 0,
    );

    let pose = "idle_0";
    if (player.anim === "attack") {
      pose = "attack_0";
    } else if (player.anim === "walk" || player.anim === "run") {
      const cycle = Math.floor(player.animTimer) % 4;
      pose = cycle === 0 ? "walk_0" : cycle === 2 ? "walk_1" : "idle_0";
    }
    const frameName = `player_${player.facing}_${pose}`;
    if (this.playerSprite.frame.name !== frameName) {
      this.playerSprite.setFrame(frameName);
    }
  }

  syncPedestrians(pedestrians: ReadonlySet<PedestrianState>): void {
    let idx = 0;
    for (const ped of pedestrians) {
      if (idx >= this.pedPool.length) break;
      const sprite = this.pedPool[idx++]!;
      sprite.setPosition(ped.x, ped.y);
      sprite.setVisible(true);
      if (ped.knockedDownTimer > 0) {
        sprite.setRotation(Math.PI * 0.5);
        sprite.setTint(0xb8b8b8);
      } else {
        sprite.setRotation(0);
        sprite.clearTint();
      }
      const moving =
        Math.hypot(ped.vx, ped.vy) > 4 ||
        ped.state === "flee" ||
        ped.state === "chase_thief";
      let pose = "idle_0";
      if (moving && ped.knockedDownTimer <= 0) {
        const cycle = Math.floor(ped.animTimer) % 4;
        pose = cycle === 0 ? "walk_0" : cycle === 2 ? "walk_1" : "idle_0";
      }
      const frameName = `${ped.variant}_${ped.facing}_${pose}`;
      if (sprite.frame.name !== frameName) {
        sprite.setFrame(frameName);
      }
    }
    for (let i = idx; i < this.pedPool.length; i++) {
      this.pedPool[i]!.setVisible(false);
    }
    this.activePedSprites = idx;
  }

  syncVehicles(vehicles: ReadonlySet<VehicleState>): void {
    let idx = 0;
    for (const veh of vehicles) {
      if (idx >= this.vehPool.length) break;
      const sprite = this.vehPool[idx++]!;
      const spec = getVehicleSpec(veh.kind);
      sprite.setPosition(veh.x, veh.y);
      sprite.setRotation(veh.angle);
      sprite.setVisible(true);
      sprite.setDepth(veh.kind === "helicopter" ? 30 : 9);
      if (veh.hp <= 0) {
        sprite.setTint(0x666666);
      } else {
        sprite.clearTint();
      }
      if (sprite.frame.name !== spec.frame) {
        sprite.setFrame(spec.frame);
      }
    }
    for (let i = idx; i < this.vehPool.length; i++) {
      this.vehPool[i]!.setVisible(false);
    }
    this.activeVehSprites = idx;
  }

  syncProjectilesAndEffects(
    projectiles: ReadonlySet<ProjectileState>,
    effects: readonly EffectParticle[],
  ): void {
    let pIdx = 0;
    for (const proj of projectiles) {
      if (pIdx >= this.projPool.length) break;
      const s = this.projPool[pIdx++]!;
      s.setPosition(proj.x, proj.y);
      s.setRotation(proj.angle);
      s.setVisible(true);
      const frame = proj.isThrowable ? "pickup_ammo" : "bullet";
      if (s.frame.name !== frame) s.setFrame(frame);
      s.setScale(proj.isThrowable ? 0.55 : 1);
    }
    for (let i = pIdx; i < this.projPool.length; i++) {
      this.projPool[i]!.setVisible(false);
    }
    this.activeProjSprites = pIdx;

    let fIdx = 0;
    for (const fx of effects) {
      if (fIdx >= this.fxPool.length) break;
      const s = this.fxPool[fIdx++]!;
      s.setPosition(fx.x, fx.y);
      s.setVisible(true);
      if (s.frame.name !== fx.kind) s.setFrame(fx.kind);
      const alpha = Math.max(0, fx.life / fx.maxLife);
      s.setAlpha(alpha);
      s.setScale(fx.scale * (fx.kind === "smoke_puff" ? 1.5 - alpha * 0.5 : 1));
    }
    for (let i = fIdx; i < this.fxPool.length; i++) {
      this.fxPool[i]!.setVisible(false);
    }
    this.activeFxSprites = fIdx;
  }

  getDrawCallEstimate(): number {
    const anySprites =
      (this.playerSprite?.visible ? 1 : 0) +
      this.activePedSprites +
      this.activeVehSprites +
      this.activeProjSprites +
      this.activeFxSprites;
    return anySprites > 0 ? 1 : 0;
  }

  destroy(): void {
    this.playerSprite?.destroy();
    this.playerSprite = null;
    for (const s of this.pedPool) s.destroy();
    for (const s of this.vehPool) s.destroy();
    for (const s of this.projPool) s.destroy();
    for (const s of this.fxPool) s.destroy();
    this.pedPool.length = 0;
    this.vehPool.length = 0;
    this.projPool.length = 0;
    this.fxPool.length = 0;
  }
}
