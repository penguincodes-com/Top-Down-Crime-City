import Phaser from "phaser";
import type { PlayerState } from "../entities/types.ts";

export class EntityRenderer {
  private readonly scene: Phaser.Scene;
  private playerSprite: Phaser.GameObjects.Sprite | null = null;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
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

  getDrawCallEstimate(): number {
    return this.playerSprite?.visible ? 1 : 0;
  }

  destroy(): void {
    this.playerSprite?.destroy();
    this.playerSprite = null;
  }
}
