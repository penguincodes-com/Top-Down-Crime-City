import Phaser from "phaser";
import type { PedestrianState } from "../entities/PedestrianState.ts";
import type {
  PoliceState,
  RoadblockState,
  SpikeStripState,
} from "../entities/PoliceState.ts";
import type {
  EffectParticle,
  ProjectileState,
} from "../entities/ProjectileState.ts";
import type { PlayerState } from "../entities/types.ts";
import type { VehicleState } from "../entities/VehicleState.ts";
import type { MissionTargetEntity } from "../missions/MissionTypes.ts";
import type { PickupState } from "../systems/PickupSystem.ts";
import { getVehicleSpec } from "../systems/TrafficSystem.ts";

export class EntityRenderer {
  private readonly scene: Phaser.Scene;
  private playerSprite: Phaser.GameObjects.Sprite | null = null;
  private rotorSprite: Phaser.GameObjects.Sprite | null = null;
  private readonly pedPool: Phaser.GameObjects.Sprite[] = [];
  private readonly policePool: Phaser.GameObjects.Sprite[] = [];
  private readonly vehPool: Phaser.GameObjects.Sprite[] = [];
  private readonly projPool: Phaser.GameObjects.Sprite[] = [];
  private readonly fxPool: Phaser.GameObjects.Sprite[] = [];
  private readonly spikePool: Phaser.GameObjects.Sprite[] = [];
  private readonly roadblockPool: Phaser.GameObjects.Rectangle[] = [];
  private readonly pickupPool: Phaser.GameObjects.Sprite[] = [];
  private missionMarkerSprite: Phaser.GameObjects.Sprite | null = null;
  private missionTargetSprite: Phaser.GameObjects.Sprite | null = null;
  private activePedSprites = 0;
  private activePoliceSprites = 0;
  private activeVehSprites = 0;
  private activeProjSprites = 0;
  private activeFxSprites = 0;
  private rotorSpin = 0;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
  }

  initPools(
    maxPeds = 120,
    maxVehicles = 40,
    maxProjectiles = 64,
    maxFx = 96,
    maxPolice = 20,
  ): void {
    for (let i = 0; i < maxPeds; i++) {
      const s = this.scene.add.sprite(0, 0, "atlas", "civ0_down_idle_0");
      s.setDepth(8).setVisible(false);
      this.pedPool.push(s);
    }
    for (let i = 0; i < maxPolice; i++) {
      const s = this.scene.add.sprite(0, 0, "atlas", "police_down_idle_0");
      s.setDepth(9).setVisible(false);
      this.policePool.push(s);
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
    for (let i = 0; i < 6; i++) {
      const s = this.scene.add.sprite(0, 0, "atlas", "spike_strip");
      s.setDepth(5).setVisible(false);
      this.spikePool.push(s);
    }
    for (let i = 0; i < 8; i++) {
      const r = this.scene.add.rectangle(0, 0, 28, 12, 0xe47024, 1);
      r.setStrokeStyle(2, 0xf2f2f2).setDepth(7).setVisible(false);
      this.roadblockPool.push(r);
    }
    this.rotorSprite = this.scene.add
      .sprite(0, 0, "atlas", "helicopter_rotor")
      .setDepth(31)
      .setVisible(false);
    for (let i = 0; i < 48; i++) {
      const s = this.scene.add.sprite(0, 0, "atlas", "pickup_cash");
      s.setDepth(7).setVisible(false);
      this.pickupPool.push(s);
    }
    this.missionMarkerSprite = this.scene.add
      .sprite(0, 0, "atlas", "mission_marker")
      .setDepth(6)
      .setVisible(false);
    this.missionTargetSprite = this.scene.add
      .sprite(0, 0, "atlas", "swat_down_idle_0")
      .setDepth(9)
      .setTint(0xff6b52)
      .setVisible(false);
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

  syncPlayer(player: PlayerState, outfitTint = 0xffffff): void {
    if (!this.playerSprite) return;
    this.playerSprite.setPosition(player.x, player.y);
    this.playerSprite.setVisible(player.vehicleId === null);
    this.playerSprite.setRotation(
      player.knockedDownTimer > 0 ? Math.PI * 0.5 : 0,
    );
    if (outfitTint === 0xffffff) {
      this.playerSprite.clearTint();
    } else {
      this.playerSprite.setTint(outfitTint);
    }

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

  syncPolice(
    officers: ReadonlySet<PoliceState>,
    roadblocks: readonly RoadblockState[],
    spikeStrips: readonly SpikeStripState[],
  ): void {
    let idx = 0;
    for (const cop of officers) {
      if (idx >= this.policePool.length) break;
      const sprite = this.policePool[idx++]!;
      sprite.setPosition(cop.x, cop.y);
      sprite.setVisible(true);
      const moving = Math.hypot(cop.vx, cop.vy) > 4;
      let pose = "idle_0";
      if (cop.fireCooldown > 0.25 && cop.aiState === "pursue") {
        pose = "attack_0";
      } else if (moving) {
        const cycle = Math.floor(cop.animTimer) % 4;
        pose = cycle === 0 ? "walk_0" : cycle === 2 ? "walk_1" : "idle_0";
      }
      const frameName = `${cop.variant}_${cop.facing}_${pose}`;
      if (sprite.frame.name !== frameName) {
        sprite.setFrame(frameName);
      }
    }
    for (let i = idx; i < this.policePool.length; i++) {
      this.policePool[i]!.setVisible(false);
    }
    this.activePoliceSprites = idx;

    for (let i = 0; i < this.roadblockPool.length; i++) {
      const r = this.roadblockPool[i]!;
      const rb = roadblocks[i];
      if (rb) {
        r.setPosition(rb.x, rb.y).setVisible(true);
      } else {
        r.setVisible(false);
      }
    }

    for (let i = 0; i < this.spikePool.length; i++) {
      const s = this.spikePool[i]!;
      const st = spikeStrips[i];
      if (st) {
        s.setPosition(st.x, st.y).setRotation(st.angle).setVisible(true);
        s.setAlpha(st.triggered ? 0.45 : 1);
      } else {
        s.setVisible(false);
      }
    }
  }

  syncVehicles(vehicles: ReadonlySet<VehicleState>, dt = 1 / 60): void {
    let idx = 0;
    let heliVeh: VehicleState | null = null;
    for (const veh of vehicles) {
      if (idx >= this.vehPool.length) break;
      const sprite = this.vehPool[idx++]!;
      const spec = getVehicleSpec(veh.kind);
      sprite.setPosition(veh.x, veh.y);
      sprite.setRotation(veh.angle);
      sprite.setVisible(true);
      sprite.setDepth(veh.kind === "helicopter" ? 30 : 9);
      if (veh.kind === "helicopter") {
        heliVeh = veh;
      }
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

    if (this.rotorSprite) {
      if (heliVeh) {
        this.rotorSpin = (this.rotorSpin + dt * 20) % (Math.PI * 2);
        this.rotorSprite
          .setPosition(heliVeh.x, heliVeh.y)
          .setRotation(this.rotorSpin)
          .setVisible(true);
      } else {
        this.rotorSprite.setVisible(false);
      }
    }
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

  syncPickupsAndMission(
    pickups: ReadonlySet<PickupState>,
    markerX: number | null,
    markerY: number | null,
    target: MissionTargetEntity | null,
    pulseTime: number,
  ): void {
    let idx = 0;
    for (const p of pickups) {
      if (idx >= this.pickupPool.length) break;
      const s = this.pickupPool[idx++]!;
      const frame =
        p.kind === "cash"
          ? "pickup_cash"
          : p.kind === "medkit"
            ? "pickup_medkit"
            : p.kind === "ammo"
              ? "pickup_ammo"
              : "pickup_weapon";
      s.setPosition(p.x, p.y + Math.sin(pulseTime * 4 + p.id) * 2).setVisible(
        true,
      );
      if (s.frame.name !== frame) s.setFrame(frame);
    }
    for (let i = idx; i < this.pickupPool.length; i++) {
      this.pickupPool[i]!.setVisible(false);
    }

    if (this.missionMarkerSprite) {
      if (markerX !== null && markerY !== null) {
        const scale = 1 + Math.sin(pulseTime * 5) * 0.15;
        this.missionMarkerSprite
          .setPosition(markerX, markerY)
          .setScale(scale)
          .setVisible(true);
      } else {
        this.missionMarkerSprite.setVisible(false);
      }
    }

    if (this.missionTargetSprite) {
      if (target && target.hp > 0) {
        this.missionTargetSprite
          .setPosition(target.x, target.y)
          .setVisible(true);
      } else {
        this.missionTargetSprite.setVisible(false);
      }
    }
  }

  getDrawCallEstimate(): number {
    const anySprites =
      (this.playerSprite?.visible ? 1 : 0) +
      this.activePedSprites +
      this.activePoliceSprites +
      this.activeVehSprites +
      this.activeProjSprites +
      this.activeFxSprites;
    return anySprites > 0 ? 1 : 0;
  }

  destroy(): void {
    this.playerSprite?.destroy();
    this.rotorSprite?.destroy();
    this.playerSprite = null;
    this.rotorSprite = null;
    for (const s of this.pedPool) s.destroy();
    for (const s of this.policePool) s.destroy();
    for (const s of this.vehPool) s.destroy();
    for (const s of this.projPool) s.destroy();
    for (const s of this.fxPool) s.destroy();
    for (const s of this.spikePool) s.destroy();
    for (const r of this.roadblockPool) r.destroy();
    this.pedPool.length = 0;
    this.policePool.length = 0;
    this.vehPool.length = 0;
    this.projPool.length = 0;
    this.fxPool.length = 0;
    this.spikePool.length = 0;
    this.roadblockPool.length = 0;
    for (const p of this.pickupPool) p.destroy();
    this.pickupPool.length = 0;
    this.missionMarkerSprite?.destroy();
    this.missionTargetSprite?.destroy();
    this.missionMarkerSprite = null;
    this.missionTargetSprite = null;
  }
}
