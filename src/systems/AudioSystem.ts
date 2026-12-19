import type { EventBus } from "../core/EventBus.ts";
import type { DistrictId, PlayerState } from "../entities/types.ts";
import type { VehicleState } from "../entities/VehicleState.ts";
import { clamp, distance, TILE_SIZE } from "../utils/math.ts";
import type { WorldGrid } from "../world/WorldGrid.ts";

export interface AudioAdapter {
  unlock(): void;
  setVolumes(master: number, music: number, sfx: number): void;
  playSfx(key: string, volume?: number, rate?: number): void;
  updateEngineLoop(active: boolean, volume: number, rate: number): void;
  updateSirenLoop(active: boolean, volume: number): void;
  setDistrictMusic(district: DistrictId, active: boolean): void;
  destroy(): void;
}

export class AudioSystem {
  private readonly adapter: AudioAdapter;
  private footstepTimer = 0;
  private unlocked = false;

  constructor(adapter: AudioAdapter) {
    this.adapter = adapter;
  }

  attachBus(bus: EventBus): () => void {
    const offs = [
      bus.on("weapon:fired", ({ weaponId, isPlayer }) => {
        const key =
          weaponId === "smg"
            ? "smg"
            : weaponId === "shotgun"
              ? "shotgun"
              : "pistol";
        this.play(key, isPlayer ? 0.85 : 0.45);
      }),
      bus.on("weapon:melee", () => this.play("melee", 0.7)),
      bus.on("mission:completed", () => this.play("mission_complete", 0.9)),
      bus.on("mission:failed", () => this.play("mission_failed", 0.9)),
      bus.on("audio:play", ({ key, volume, pitch }) =>
        this.play(key, volume ?? 0.75, pitch ?? 1),
      ),
    ];
    return () => {
      for (const off of offs) off();
    };
  }

  unlock(): void {
    if (this.unlocked) return;
    this.unlocked = true;
    this.adapter.unlock();
  }

  setVolumes(master: number, music: number, sfx: number): void {
    this.adapter.setVolumes(
      clamp(master, 0, 1),
      clamp(music, 0, 1),
      clamp(sfx, 0, 1),
    );
  }

  play(key: string, volume = 0.75, rate = 1): void {
    if (!this.unlocked) return;
    this.adapter.playSfx(key, volume, rate);
  }

  update(
    dt: number,
    player: PlayerState,
    grid: WorldGrid,
    vehicles: ReadonlySet<VehicleState>,
    musicEnabled: boolean,
  ): void {
    if (!this.unlocked) return;

    const district = grid.getDistrictAtTile(
      Math.floor(player.x / TILE_SIZE),
      Math.floor(player.y / TILE_SIZE),
    );
    this.adapter.setDistrictMusic(district, musicEnabled);

    // Footsteps varied by surface
    const speed = Math.hypot(player.vx, player.vy);
    if (
      player.vehicleId === null &&
      speed > 24 &&
      player.knockedDownTimer <= 0
    ) {
      this.footstepTimer -= dt * (player.anim === "run" ? 1.5 : 1.0);
      if (this.footstepTimer <= 0) {
        this.footstepTimer = 0.36;
        const surf = grid.getSurfaceAtWorld(player.x, player.y);
        const pitch = surf === "grass" ? 0.75 : surf === "road" ? 1.12 : 0.96;
        this.adapter.playSfx("footstep", 0.38, pitch);
      }
    } else {
      this.footstepTimer = 0.05;
    }

    // Engine loop pitch scaled by speed
    if (player.vehicleId !== null) {
      let playerCarSpeed = 0;
      for (const v of vehicles) {
        if (v.id === player.vehicleId) {
          playerCarSpeed = Math.abs(v.speed);
          break;
        }
      }
      const rate = 0.75 + clamp(playerCarSpeed / 420, 0, 1.1);
      this.adapter.updateEngineLoop(true, 0.3, rate);
    } else {
      this.adapter.updateEngineLoop(false, 0, 1);
    }

    // Police siren proximity volume
    let nearestSirenDist = Infinity;
    for (const v of vehicles) {
      if (v.isPolice && v.sirenActive) {
        const d = distance(player.x, player.y, v.x, v.y);
        if (d < nearestSirenDist) nearestSirenDist = d;
      }
    }
    if (nearestSirenDist < 22 * TILE_SIZE) {
      const vol =
        clamp(1 - nearestSirenDist / (22 * TILE_SIZE), 0.05, 0.6) * 0.65;
      this.adapter.updateSirenLoop(true, vol);
    } else {
      this.adapter.updateSirenLoop(false, 0);
    }
  }

  destroy(): void {
    this.adapter.destroy();
  }
}
