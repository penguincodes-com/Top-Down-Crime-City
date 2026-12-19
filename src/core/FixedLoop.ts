/**
 * Fixed-timestep simulation accumulator (default 60 Hz).
 * Clamps frame delta so tab switches or hitches never cause tunneling.
 */
export class FixedLoop {
  readonly fixedStepSec: number;
  readonly maxFrameDeltaSec: number;
  private accumulator = 0;
  private totalSimTime = 0;
  private stepCount = 0;

  constructor(hz = 60, maxFrameDeltaSec = 0.1) {
    this.fixedStepSec = 1 / hz;
    this.maxFrameDeltaSec = maxFrameDeltaSec;
  }

  /**
   * Advances the accumulator by deltaSec and invokes stepFn for each fixed step.
   * Returns the number of simulation steps executed and the interpolation alpha [0, 1).
   */
  tick(
    deltaSec: number,
    stepFn: (dt: number) => void,
  ): { steps: number; alpha: number } {
    const clamped = Math.min(Math.max(deltaSec, 0), this.maxFrameDeltaSec);
    this.accumulator += clamped;
    let steps = 0;
    const maxStepsPerFrame = 8;

    while (this.accumulator >= this.fixedStepSec && steps < maxStepsPerFrame) {
      stepFn(this.fixedStepSec);
      this.accumulator -= this.fixedStepSec;
      this.totalSimTime += this.fixedStepSec;
      this.stepCount++;
      steps++;
    }

    if (steps === maxStepsPerFrame) {
      this.accumulator = 0;
    }

    return {
      steps,
      alpha: this.accumulator / this.fixedStepSec,
    };
  }

  get elapsedSec(): number {
    return this.totalSimTime;
  }

  get totalSteps(): number {
    return this.stepCount;
  }

  reset(): void {
    this.accumulator = 0;
  }
}
