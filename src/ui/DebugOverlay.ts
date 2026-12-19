import type { Profiler } from "../core/Profiler.ts";
import type { PlayerState } from "../entities/types.ts";
import type { DayNightState } from "../systems/DayNightSystem.ts";
import type { WorldGrid } from "../world/WorldGrid.ts";
import { TILE_SIZE } from "../utils/math.ts";

export class DebugOverlay {
  private readonly el: HTMLDivElement;

  constructor(parent: HTMLElement) {
    this.el = document.createElement("div");
    this.el.id = "debug-overlay";
    this.el.className = "debug-overlay hidden";
    parent.appendChild(this.el);
  }

  update(
    profiler: Profiler,
    player: PlayerState,
    grid: WorldGrid,
    dayNight: DayNightState,
  ): void {
    const enabled = profiler.isEnabled();
    this.el.classList.toggle("hidden", !enabled);
    if (!enabled) return;

    const snap = profiler.getSnapshot();
    const tx = Math.floor(player.x / TILE_SIZE);
    const ty = Math.floor(player.y / TILE_SIZE);
    const district = grid.getDistrictAtTile(tx, ty);
    const speedTiles = (Math.hypot(player.vx, player.vy) / TILE_SIZE).toFixed(
      2,
    );
    const mem =
      snap.memoryMb !== null ? `${snap.memoryMb.toFixed(1)} MB` : "n/a";

    this.el.innerHTML = [
      `<strong>DEBUG (F3)</strong>`,
      `FPS: ${snap.fps} | Frame: ${snap.frameTimeMs.toFixed(2)} ms | Sim: ${snap.simTimeMs.toFixed(2)} ms`,
      `Draw calls: ${snap.drawCalls} | Chunks: ${snap.activeChunks} | Mem: ${mem}`,
      `Entities: Peds ${snap.pedestrians} | Veh ${snap.vehicles} | Cop ${snap.police} | Proj ${snap.projectiles} | Lights ${snap.lights}`,
      `District: ${district} (${tx}, ${ty}) | Speed: ${speedTiles} t/s | Anim: ${player.anim}/${player.facing}`,
      `Time: Day ${dayNight.day} ${dayNight.formattedTime} (${dayNight.phase}) | Vis: ${Math.round(dayNight.visibilityMultiplier * 100)}%`,
      `HP: ${Math.round(player.hp)}/${player.maxHp} | Stamina: ${Math.round(player.stamina)}/${player.maxStamina}`,
    ].join("<br>");
  }

  destroy(): void {
    this.el.remove();
  }
}
