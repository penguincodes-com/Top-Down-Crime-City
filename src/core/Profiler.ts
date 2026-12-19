export interface ProfilerSnapshot {
  fps: number;
  frameTimeMs: number;
  simTimeMs: number;
  drawCalls: number;
  activeChunks: number;
  pedestrians: number;
  vehicles: number;
  police: number;
  projectiles: number;
  lights: number;
  memoryMb: number | null;
}

export class Profiler {
  private enabled = false;
  private frameTimeAvgMs = 16.6;
  private simTimeAvgMs = 1.0;
  private fpsAvg = 60;
  private drawCalls = 0;
  private activeChunks = 0;
  private pedestrians = 0;
  private vehicles = 0;
  private police = 0;
  private projectiles = 0;
  private lights = 0;

  isEnabled(): boolean {
    return this.enabled;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  toggle(): boolean {
    this.enabled = !this.enabled;
    return this.enabled;
  }

  recordFrame(frameDeltaMs: number, simDeltaMs: number): void {
    const alpha = 0.08;
    this.frameTimeAvgMs =
      this.frameTimeAvgMs * (1 - alpha) + frameDeltaMs * alpha;
    this.simTimeAvgMs = this.simTimeAvgMs * (1 - alpha) + simDeltaMs * alpha;
    const instantFps = frameDeltaMs > 0 ? 1000 / frameDeltaMs : 60;
    this.fpsAvg = this.fpsAvg * (1 - alpha) + Math.min(instantFps, 240) * alpha;
  }

  setCounts(counts: {
    drawCalls?: number;
    activeChunks?: number;
    pedestrians?: number;
    vehicles?: number;
    police?: number;
    projectiles?: number;
    lights?: number;
  }): void {
    if (counts.drawCalls !== undefined) this.drawCalls = counts.drawCalls;
    if (counts.activeChunks !== undefined)
      this.activeChunks = counts.activeChunks;
    if (counts.pedestrians !== undefined) this.pedestrians = counts.pedestrians;
    if (counts.vehicles !== undefined) this.vehicles = counts.vehicles;
    if (counts.police !== undefined) this.police = counts.police;
    if (counts.projectiles !== undefined) this.projectiles = counts.projectiles;
    if (counts.lights !== undefined) this.lights = counts.lights;
  }

  getSnapshot(): ProfilerSnapshot {
    let memoryMb: number | null = null;
    if (typeof performance !== "undefined") {
      const perfMem = (
        performance as unknown as { memory?: { usedJSHeapSize: number } }
      ).memory;
      if (perfMem && typeof perfMem.usedJSHeapSize === "number") {
        memoryMb =
          Math.round((perfMem.usedJSHeapSize / (1024 * 1024)) * 10) / 10;
      }
    }
    return {
      fps: Math.round(this.fpsAvg),
      frameTimeMs: Math.round(this.frameTimeAvgMs * 100) / 100,
      simTimeMs: Math.round(this.simTimeAvgMs * 100) / 100,
      drawCalls: this.drawCalls,
      activeChunks: this.activeChunks,
      pedestrians: this.pedestrians,
      vehicles: this.vehicles,
      police: this.police,
      projectiles: this.projectiles,
      lights: this.lights,
      memoryMb,
    };
  }
}
