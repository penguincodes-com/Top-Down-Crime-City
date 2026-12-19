import type { IntersectionMeta } from "../world/CityMeta.ts";

export type SignalColor = "green" | "yellow" | "red";

export interface TrafficLightConfig {
  greenSec: number;
  yellowSec: number;
  redSec: number;
}

export interface IntersectionLightState {
  id: string;
  tx: number;
  ty: number;
  timerSec: number;
  nsColor: SignalColor;
  ewColor: SignalColor;
}

/**
 * Manages intersection signal cycles (default 8s green / 2s yellow / 8s red).
 */
export class TrafficLightSystem {
  private readonly cfg: TrafficLightConfig;
  private readonly lights = new Map<string, IntersectionLightState>();
  private readonly byTile = new Map<string, IntersectionLightState>();

  constructor(
    intersections: IntersectionMeta[],
    cfg: TrafficLightConfig = { greenSec: 8, yellowSec: 2, redSec: 8 },
  ) {
    this.cfg = cfg;
    const cycleTotal = cfg.greenSec + cfg.yellowSec + cfg.redSec;
    intersections.forEach((inter, idx) => {
      // Stagger neighboring intersections so traffic flows cleanly in waves
      const offset = (idx % 3) * (cycleTotal / 3);
      const state: IntersectionLightState = {
        id: inter.id,
        tx: inter.tx,
        ty: inter.ty,
        timerSec: offset % cycleTotal,
        nsColor: "green",
        ewColor: "red",
      };
      this.computeColors(state);
      this.lights.set(inter.id, state);
      this.byTile.set(`${inter.tx},${inter.ty}`, state);
    });
  }

  update(dt: number): void {
    const cycleTotal = this.cfg.greenSec + this.cfg.yellowSec + this.cfg.redSec;
    for (const light of this.lights.values()) {
      light.timerSec = (light.timerSec + dt) % cycleTotal;
      this.computeColors(light);
    }
  }

  getLightAtIntersection(
    tx: number,
    ty: number,
  ): IntersectionLightState | undefined {
    // Intersections are 2x2 tiles (ix..ix+1, iy..iy+1); normalize to top-left tile
    const baseTx = tx - ((tx - 7) % 16);
    const baseTy = ty - ((ty - 7) % 16);
    return this.byTile.get(`${baseTx},${baseTy}`);
  }

  getSignalForDirection(
    tx: number,
    ty: number,
    dirX: number,
    dirY: number,
  ): SignalColor {
    const light = this.getLightAtIntersection(tx, ty);
    if (!light) return "green";
    return Math.abs(dirY) >= Math.abs(dirX) ? light.nsColor : light.ewColor;
  }

  getAllLights(): IterableIterator<IntersectionLightState> {
    return this.lights.values();
  }

  private computeColors(light: IntersectionLightState): void {
    const { greenSec, yellowSec, redSec } = this.cfg;
    const t = light.timerSec;
    const nsYellowEnd = greenSec + yellowSec;

    if (t < greenSec) {
      light.nsColor = "green";
      light.ewColor = "red";
    } else if (t < nsYellowEnd) {
      light.nsColor = "yellow";
      light.ewColor = "red";
    } else {
      light.nsColor = "red";
      const ewElapsed = t - nsYellowEnd;
      const ewGreenDur = Math.max(1, redSec - yellowSec);
      light.ewColor = ewElapsed < ewGreenDur ? "green" : "yellow";
    }
  }
}
