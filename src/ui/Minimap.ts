import type { PoliceState } from "../entities/PoliceState.ts";
import type { PlayerState } from "../entities/types.ts";
import type { VehicleState } from "../entities/VehicleState.ts";
import { clamp, TILE_SIZE } from "../utils/math.ts";
import type { BuildingInfo } from "../world/CityMeta.ts";
import type { WorldGrid } from "../world/WorldGrid.ts";

export class Minimap {
  readonly container: HTMLDivElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly zoomBadge: HTMLDivElement;
  private baseMapCanvas: HTMLCanvasElement | null = null;
  private zoomLevel = 2.0; // pixels per tile (160px view = ~80 tiles at 2x, toggleable 1.4x / 2.0x / 3.0x)
  private readonly zoomSteps = [1.4, 2.0, 2.8];
  private zoomIdx = 1;

  constructor(parent: HTMLElement) {
    this.container = document.createElement("div");
    this.container.id = "hud-minimap-wrap";
    this.container.className = "hud-minimap-wrap";

    this.canvas = document.createElement("canvas");
    this.canvas.id = "hud-minimap";
    this.canvas.width = 160;
    this.canvas.height = 160;
    this.ctx = this.canvas.getContext("2d");

    this.zoomBadge = document.createElement("div");
    this.zoomBadge.className = "minimap-zoom-badge";
    this.zoomBadge.textContent = "2.0x (M)";

    this.container.appendChild(this.canvas);
    this.container.appendChild(this.zoomBadge);
    parent.appendChild(this.container);

    // Pinch zoom on touch devices & wheel zoom on minimap
    let lastPinchDist = 0;
    this.container.addEventListener(
      "wheel",
      (e) => {
        e.stopPropagation();
        this.adjustZoom(e.deltaY);
      },
      { passive: true },
    );
    this.container.addEventListener(
      "touchstart",
      (e) => {
        if (e.touches.length === 2) {
          const t0 = e.touches[0]!;
          const t1 = e.touches[1]!;
          lastPinchDist = Math.hypot(
            t1.clientX - t0.clientX,
            t1.clientY - t0.clientY,
          );
        }
      },
      { passive: true },
    );
    this.container.addEventListener(
      "touchmove",
      (e) => {
        if (e.touches.length === 2) {
          const t0 = e.touches[0]!;
          const t1 = e.touches[1]!;
          const cur = Math.hypot(
            t1.clientX - t0.clientX,
            t1.clientY - t0.clientY,
          );
          if (lastPinchDist > 0) {
            const delta = cur - lastPinchDist;
            if (Math.abs(delta) > 4) {
              this.adjustZoom(delta > 0 ? -1 : 1);
              lastPinchDist = cur;
            }
          }
        }
      },
      { passive: true },
    );
  }

  initBaseMap(grid: WorldGrid): void {
    const off = document.createElement("canvas");
    off.width = grid.widthTiles;
    off.height = grid.heightTiles;
    const octx = off.getContext("2d");
    if (!octx) return;

    const img = octx.createImageData(grid.widthTiles, grid.heightTiles);
    for (let y = 0; y < grid.heightTiles; y++) {
      for (let x = 0; x < grid.widthTiles; x++) {
        const idx = y * grid.widthTiles + x;
        const g = grid.ground[idx] ?? 0;
        const w = grid.walls[idx] ?? 0;
        let r = 86;
        let gr = 92;
        let b = 102;

        if (w === 9 || (g === 9 && w === 0)) {
          r = 34;
          gr = 96;
          b = 158; // water
        } else if (w >= 14 && w <= 17) {
          r = 50;
          gr = 56;
          b = 68; // buildings
        } else if (g >= 3 && g <= 8) {
          r = 32;
          gr = 35;
          b = 42; // roads
        } else if (g === 11) {
          r = 128;
          gr = 132;
          b = 140; // bridges
        } else if (g === 1) {
          r = 62;
          gr = 120;
          b = 66; // grass
        } else if (g === 10) {
          r = 136;
          gr = 96;
          b = 58; // piers
        }

        const p = idx * 4;
        img.data[p] = r;
        img.data[p + 1] = gr;
        img.data[p + 2] = b;
        img.data[p + 3] = 255;
      }
    }
    octx.putImageData(img, 0, 0);
    this.baseMapCanvas = off;
  }

  cycleZoom(): void {
    this.zoomIdx = (this.zoomIdx + 1) % this.zoomSteps.length;
    this.zoomLevel = this.zoomSteps[this.zoomIdx]!;
    this.zoomBadge.textContent = `${this.zoomLevel.toFixed(1)}x (M)`;
  }

  adjustZoom(deltaY: number): void {
    if (deltaY === 0) return;
    this.zoomLevel = clamp(
      this.zoomLevel + (deltaY < 0 ? 0.25 : -0.25),
      1.0,
      3.5,
    );
    this.zoomBadge.textContent = `${this.zoomLevel.toFixed(1)}x (M)`;
  }

  render(
    player: PlayerState,
    policeOfficers: ReadonlySet<PoliceState>,
    vehicles: ReadonlySet<VehicleState>,
    buildings: readonly BuildingInfo[],
    markerX: number | null,
    markerY: number | null,
    timeSec: number,
  ): void {
    const ctx = this.ctx;
    if (!ctx || !this.baseMapCanvas) return;

    const size = 160;
    const half = size * 0.5;
    const playerTx = player.x / TILE_SIZE;
    const playerTy = player.y / TILE_SIZE;
    const rot =
      player.vehicleId !== null ? -(player.aimAngle + Math.PI * 0.5) : 0;

    ctx.save();
    ctx.fillStyle = "#0d1118";
    ctx.fillRect(0, 0, size, size);

    // Clip circular/rounded minimap content
    ctx.translate(half, half);
    ctx.rotate(rot);
    ctx.scale(this.zoomLevel, this.zoomLevel);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.baseMapCanvas, -playerTx, -playerTy);

    // Facility markers (shops, garages, chop shop)
    for (const b of buildings) {
      if (b.role === "generic") continue;
      const bx = b.doorTile.tx + 0.5 - playerTx;
      const by = b.doorTile.ty + 0.5 - playerTy;
      if (Math.abs(bx) > 65 || Math.abs(by) > 65) continue;
      ctx.fillStyle =
        b.role === "chop_shop"
          ? "#4cd964"
          : b.role === "garage"
            ? "#f4b942"
            : b.role === "hospital"
              ? "#ff6b6b"
              : "#6ec6ff";
      ctx.fillRect(bx - 1.5, by - 1.5, 3, 3);
    }

    // Police officers & cruisers
    const flashBlue = Math.floor(timeSec * 6) % 2 === 0;
    for (const cop of policeOfficers) {
      if (!cop.active || cop.hp <= 0) continue;
      const px = cop.x / TILE_SIZE - playerTx;
      const py = cop.y / TILE_SIZE - playerTy;
      ctx.fillStyle = flashBlue ? "#3da5ff" : "#ff4c4c";
      ctx.beginPath();
      ctx.arc(px, py, 2.2 / this.zoomLevel + 0.8, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const v of vehicles) {
      if (!v.isPolice) continue;
      const vx = v.x / TILE_SIZE - playerTx;
      const vy = v.y / TILE_SIZE - playerTy;
      ctx.fillStyle = flashBlue ? "#3da5ff" : "#ff4c4c";
      ctx.fillRect(vx - 1.5, vy - 1.5, 3.2, 3.2);
    }

    // Mission waypoint marker
    if (markerX !== null && markerY !== null) {
      const mx = markerX / TILE_SIZE - playerTx;
      const my = markerY / TILE_SIZE - playerTy;
      const maxEdge = (half - 10) / this.zoomLevel;
      const d = Math.hypot(mx, my);
      const clampedX = d > maxEdge ? (mx / d) * maxEdge : mx;
      const clampedY = d > maxEdge ? (my / d) * maxEdge : my;
      ctx.fillStyle = "#f4b942";
      ctx.strokeStyle = "#111";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(clampedX, clampedY, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();

    // Player center indicator
    ctx.save();
    ctx.translate(half, half);
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#111111";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -5);
    ctx.lineTo(4, 4);
    ctx.lineTo(-4, 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  setVisible(visible: boolean): void {
    this.container.classList.toggle("hidden", !visible);
  }

  destroy(): void {
    this.container.remove();
  }
}
