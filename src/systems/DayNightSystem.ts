import { clamp } from "../utils/math.ts";

export type DayPhase = "dawn" | "day" | "dusk" | "night";

export interface DayNightState {
  day: number;
  hours: number;
  phase: DayPhase;
  tintColor: number;
  tintAlpha: number;
  nightFactor: number;
  visibilityMultiplier: number;
  formattedTime: string;
}

/**
 * 12 real minutes = 24 in-game hours by default (1 real sec = 2 in-game minutes).
 */
export class DayNightSystem {
  private day = 1;
  private hours = 9.0; // start at 09:00 AM
  private readonly hoursPerRealSec: number;
  private readonly nightVisibilityMultiplier: number;

  constructor(dayLengthRealMinutes = 12, nightVisibilityMultiplier = 0.7) {
    const daySec = Math.max(1, dayLengthRealMinutes * 60);
    this.hoursPerRealSec = 24 / daySec;
    this.nightVisibilityMultiplier = clamp(nightVisibilityMultiplier, 0.3, 1);
  }

  update(dt: number): void {
    this.hours += dt * this.hoursPerRealSec;
    if (this.hours >= 24) {
      this.day += Math.floor(this.hours / 24);
      this.hours = this.hours % 24;
    }
  }

  setTime(hours: number, day = this.day): void {
    this.day = Math.max(1, Math.floor(day));
    this.hours = ((hours % 24) + 24) % 24;
  }

  getState(): DayNightState {
    const h = this.hours;
    let phase: DayPhase = "day";
    let nightFactor = 0;
    let tintColor = 0x000000;
    let tintAlpha = 0;

    if (h >= 5 && h < 7) {
      phase = "dawn";
      const t = (h - 5) / 2; // 0 -> 1
      nightFactor = 1 - t;
      tintColor = t < 0.5 ? 0x182246 : 0xff9a52;
      tintAlpha = lerpNum(0.54, 0.12, t);
    } else if (h >= 7 && h < 18) {
      phase = "day";
      nightFactor = 0;
      tintColor = 0xffffff;
      tintAlpha = 0;
    } else if (h >= 18 && h < 20) {
      phase = "dusk";
      const t = (h - 18) / 2; // 0 -> 1
      nightFactor = t;
      tintColor = t < 0.45 ? 0xff7b3d : 0x0d1533;
      tintAlpha = lerpNum(0.16, 0.56, t);
    } else {
      phase = "night";
      nightFactor = 1;
      tintColor = 0x0a122e;
      tintAlpha = 0.56;
    }

    const visibilityMultiplier =
      1 - (1 - this.nightVisibilityMultiplier) * nightFactor;
    const hh = Math.floor(h);
    const mm = Math.floor((h - hh) * 60);
    const formattedTime = `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;

    return {
      day: this.day,
      hours: h,
      phase,
      tintColor,
      tintAlpha,
      nightFactor,
      visibilityMultiplier,
      formattedTime,
    };
  }
}

function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * clamp(t, 0, 1);
}
