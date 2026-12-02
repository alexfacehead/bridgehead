// Fixed-timestep game loop. The simulation step is matched to the display
// refresh (60, 90, 120, 144 Hz …) so high-refresh screens get one fresh state
// per frame instead of repeating 60 Hz states; rendering only happens when at
// least one step ran. Frame-time statistics feed the resolution governor.
const REFRESH_RATES = [60, 72, 75, 90, 100, 120, 144, 165, 240];

export class Loop {
  private acc = 0;
  private last = 0;
  private step = 1 / 60;
  private raf = 0;
  private samples: number[] = [];
  private readonly update: (dt: number) => void;
  private readonly render: () => void;
  /** Smoothed milliseconds spent inside update + render for one frame. */
  workMs = 0;
  /** Smoothed milliseconds between animation frames. */
  frameMs = 16.7;
  /** Called about twice a second with the smoothed timings. */
  onStats: ((workMs: number, frameMs: number, stepHz: number) => void) | null = null;
  private statsTimer = 0;

  constructor(update: (dt: number) => void, render: () => void) {
    this.update = update;
    this.render = render;
  }

  start(): void {
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
  }

  get stepHz(): number { return Math.round(1 / this.step); }

  // Median of recent frame intervals -> nearest standard refresh rate.
  private calibrate(interval: number): void {
    if (interval < 0.002 || interval > 0.05) return;
    this.samples.push(interval);
    if (this.samples.length < 40) return;
    const sorted = this.samples.slice().sort((a, b) => a - b);
    const hz = 1 / sorted[sorted.length >> 1];
    this.samples.length = 0;
    let best = 60;
    for (const rate of REFRESH_RATES) if (Math.abs(rate - hz) < Math.abs(best - hz)) best = rate;
    // Never simulate slower than 60 Hz; a struggling machine keeps 60 Hz steps.
    this.step = 1 / Math.max(60, best);
  }

  private frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    let dt = (now - this.last) / 1000;
    this.last = now;
    this.calibrate(dt);
    // Ignore the long gaps of a hidden or throttled tab: they say nothing about load.
    if (dt < 0.1) this.frameMs += (dt * 1000 - this.frameMs) * 0.05;
    if (dt > 0.25) dt = 0.25; // clamp after tab-out to avoid the spiral of death
    this.acc += dt;
    // Snap tiny scheduling jitter so a steady display yields exactly one step.
    if (Math.abs(this.acc - this.step) < this.step * 0.25) this.acc = this.step;
    const began = performance.now();
    let steps = 0;
    while (this.acc >= this.step && steps < 8) {
      this.update(this.step);
      this.acc -= this.step;
      steps++;
    }
    if (steps === 8) this.acc = 0; // drop the backlog instead of chasing it
    if (steps > 0) this.render();
    this.workMs += (performance.now() - began - this.workMs) * 0.08;
    this.statsTimer += dt;
    if (this.statsTimer >= 0.5) {
      this.statsTimer = 0;
      this.onStats?.(this.workMs, this.frameMs, this.stepHz);
    }
  };
}
