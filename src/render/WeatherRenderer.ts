import Phaser from "phaser";
import type { WeatherState } from "../world/WeatherSystem.ts";

interface RainDrop {
  sprite: Phaser.GameObjects.Image;
  x: number;
  y: number;
  speed: number;
}

/**
 * Pooled rain streaks using 'rain_drop' in the single sprite atlas, strictly capped at maxParticles (300).
 */
export class WeatherRenderer {
  private readonly scene: Phaser.Scene;
  private readonly maxParticles: number;
  private readonly drops: RainDrop[] = [];
  private activeDrops = 0;

  constructor(scene: Phaser.Scene, maxParticles = 300) {
    this.scene = scene;
    this.maxParticles = Math.min(300, Math.max(0, maxParticles));
  }

  init(): void {
    const cam = this.scene.cameras.main;
    for (let i = 0; i < this.maxParticles; i++) {
      const sprite = this.scene.add
        .image(0, 0, "atlas", "rain_drop")
        .setScrollFactor(0)
        .setDepth(48)
        .setRotation(0.22)
        .setVisible(false);
      this.drops.push({
        sprite,
        x: Math.random() * cam.width,
        y: Math.random() * cam.height,
        speed: 520 + Math.random() * 220,
      });
    }
  }

  update(dt: number, state: WeatherState, camW: number, camH: number): void {
    const targetCount =
      state.intensity <= 0.02
        ? 0
        : Math.floor(this.maxParticles * state.intensity);
    this.activeDrops = targetCount;

    for (let i = 0; i < this.drops.length; i++) {
      const drop = this.drops[i]!;
      if (i >= targetCount) {
        drop.sprite.setVisible(false);
        continue;
      }
      drop.x -= drop.speed * 0.22 * dt;
      drop.y += drop.speed * dt;
      if (drop.y > camH + 12) {
        drop.y = -12;
        drop.x = Math.random() * (camW + 80);
      }
      if (drop.x < -12) {
        drop.x = camW + 8;
      }
      drop.sprite.setPosition(drop.x, drop.y);
      drop.sprite.setAlpha(0.35 + state.intensity * 0.35);
      drop.sprite.setVisible(true);
    }
  }

  getActiveCount(): number {
    return this.activeDrops;
  }

  destroy(): void {
    for (const d of this.drops) {
      d.sprite.destroy();
    }
    this.drops.length = 0;
  }
}
