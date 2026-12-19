import Phaser from "phaser";
import type { VehicleState } from "../entities/VehicleState.ts";
import type { DayNightState } from "../systems/DayNightSystem.ts";
import type { LampMeta } from "../world/CityMeta.ts";
import { tileToWorldCenter } from "../utils/math.ts";

/**
 * Full-screen time-of-day tint overlay (1 draw call) plus pooled additive
 * radial light sprites capped strictly at `maxLights` (40 by default).
 */
export class LightingRenderer {
  private readonly scene: Phaser.Scene;
  private readonly maxLights: number;
  private tintRect: Phaser.GameObjects.Rectangle | null = null;
  private readonly lightPool: Phaser.GameObjects.Image[] = [];
  private activeLightCount = 0;

  constructor(scene: Phaser.Scene, maxLights = 40) {
    this.scene = scene;
    this.maxLights = maxLights;
  }

  init(): void {
    const cam = this.scene.cameras.main;
    this.tintRect = this.scene.add
      .rectangle(
        cam.width * 0.5,
        cam.height * 0.5,
        cam.width + 4,
        cam.height + 4,
        0x0a122e,
        0,
      )
      .setScrollFactor(0)
      .setDepth(50);

    for (let i = 0; i < this.maxLights; i++) {
      const img = this.scene.add
        .image(0, 0, "atlas", "light_radial")
        .setDepth(51)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setVisible(false);
      this.lightPool.push(img);
    }
  }

  update(
    dayNight: DayNightState,
    lamps: readonly LampMeta[],
    vehicles: ReadonlySet<VehicleState>,
    camX: number,
    camY: number,
    camW: number,
    camH: number,
  ): void {
    if (this.tintRect) {
      this.tintRect.setFillStyle(dayNight.tintColor, dayNight.tintAlpha);
      this.tintRect.setVisible(dayNight.tintAlpha > 0.01);
    }

    let used = 0;
    if (dayNight.nightFactor > 0.05) {
      const margin = 120;
      const minX = camX - margin;
      const maxX = camX + camW + margin;
      const minY = camY - margin;
      const maxY = camY + camH + margin;
      const lampAlpha = Math.min(0.8, dayNight.nightFactor * 0.72);

      // 1. Vehicle headlights first (dynamic lights)
      for (const v of vehicles) {
        if (used >= this.maxLights) break;
        if (v.hp <= 0 || (v.isParked && v.driverId === null)) continue;
        if (v.x < minX || v.x > maxX || v.y < minY || v.y > maxY) continue;
        const hx = v.x + Math.cos(v.angle) * (v.width * 0.65);
        const hy = v.y + Math.sin(v.angle) * (v.width * 0.65);
        const sprite = this.lightPool[used++]!;
        sprite.setPosition(hx, hy);
        sprite.setScale(1.15);
        sprite.setTint(0xfff1ba);
        sprite.setAlpha(lampAlpha);
        sprite.setVisible(true);
      }

      // 2. Street lamps within viewport
      for (let i = 0; i < lamps.length && used < this.maxLights; i++) {
        const lamp = lamps[i]!;
        const lx = tileToWorldCenter(lamp.tx);
        const ly = tileToWorldCenter(lamp.ty);
        if (lx < minX || lx > maxX || ly < minY || ly > maxY) continue;
        const sprite = this.lightPool[used++]!;
        sprite.setPosition(lx, ly);
        sprite.setScale(1.55);
        sprite.setTint(0xffd27a);
        sprite.setAlpha(lampAlpha * 0.9);
        sprite.setVisible(true);
      }
    }

    for (let i = used; i < this.lightPool.length; i++) {
      this.lightPool[i]!.setVisible(false);
    }
    this.activeLightCount = used;
  }

  getActiveLightCount(): number {
    return this.activeLightCount;
  }

  getDrawCallEstimate(): number {
    return (
      (this.tintRect?.visible ? 1 : 0) + (this.activeLightCount > 0 ? 1 : 0)
    );
  }

  destroy(): void {
    this.tintRect?.destroy();
    this.tintRect = null;
    for (const img of this.lightPool) {
      img.destroy();
    }
    this.lightPool.length = 0;
  }
}
