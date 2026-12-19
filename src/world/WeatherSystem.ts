import { clamp } from "../utils/math.ts";

export type WeatherType = "clear" | "rain";

export interface WeatherState {
  type: WeatherType;
  intensity: number; // 0..1
  vehicleSpeedMultiplier: number;
}

export class WeatherSystem {
  private weather: WeatherType = "clear";
  private intensity = 0;
  private cycleTimer = 95; // start clear, first rain shower after ~95s
  private readonly rainVehicleMultiplier: number;

  constructor(rainVehicleMultiplier = 0.88) {
    this.rainVehicleMultiplier = clamp(rainVehicleMultiplier, 0.5, 1.0);
  }

  setWeather(type: WeatherType): void {
    this.weather = type;
    this.cycleTimer = type === "rain" ? 45 : 110;
  }

  update(dt: number): void {
    this.cycleTimer -= dt;
    if (this.cycleTimer <= 0) {
      this.setWeather(this.weather === "clear" ? "rain" : "clear");
    }

    const target = this.weather === "rain" ? 1 : 0;
    const rate = 0.35 * dt;
    if (this.intensity < target) {
      this.intensity = Math.min(target, this.intensity + rate);
    } else if (this.intensity > target) {
      this.intensity = Math.max(target, this.intensity - rate);
    }
  }

  getState(): WeatherState {
    const mult =
      this.intensity > 0.1
        ? 1 - (1 - this.rainVehicleMultiplier) * this.intensity
        : 1.0;
    return {
      type: this.weather,
      intensity: this.intensity,
      vehicleSpeedMultiplier: mult,
    };
  }
}
