export const FIXED_DT = 1 / 120;
const MAX_FRAME_DT = 0.05;
const MAX_SUBSTEPS = 6;

export interface GameLoopCallbacks {
  onFixedUpdate: (fixedDt: number) => void;
  onRender: (alpha: number, frameDt: number, fps: number) => void;
}

/**
 * Fixed-timestep simulation loop with clamped frame delta
 * and separate interpolated render callback.
 */
export class GameLoop {
  private readonly callbacks: GameLoopCallbacks;
  private rafId: number | null = null;
  private running = false;
  private lastTimeMs = 0;
  private accumulator = 0;

  // Lightweight rolling FPS estimation without per-frame allocations
  private fpsFrames = 0;
  private fpsElapsed = 0;
  private currentFps = 60;

  constructor(callbacks: GameLoopCallbacks) {
    this.callbacks = callbacks;
  }

  public get isRunning(): boolean {
    return this.running;
  }

  public start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTimeMs = performance.now();
    this.accumulator = 0;
    this.fpsFrames = 0;
    this.fpsElapsed = 0;
    this.rafId = requestAnimationFrame(this.tick);
  }

  public stop(): void {
    if (!this.running) return;
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private readonly tick = (nowMs: number): void => {
    if (!this.running) return;

    const rawDt = (nowMs - this.lastTimeMs) * 0.001;
    this.lastTimeMs = nowMs;

    // Clamp frame delta to avoid spiral of death after tab switches
    const frameDt = Math.min(Math.max(rawDt, 0), MAX_FRAME_DT);
    this.accumulator += frameDt;

    // Update FPS readout every 0.25s
    this.fpsFrames += 1;
    this.fpsElapsed += rawDt;
    if (this.fpsElapsed >= 0.25) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsElapsed);
      this.fpsFrames = 0;
      this.fpsElapsed = 0;
    }

    let steps = 0;
    while (this.accumulator >= FIXED_DT && steps < MAX_SUBSTEPS) {
      this.callbacks.onFixedUpdate(FIXED_DT);
      this.accumulator -= FIXED_DT;
      steps++;
    }
    if (steps >= MAX_SUBSTEPS && this.accumulator >= FIXED_DT) {
      this.accumulator = 0;
    }

    const alpha = this.accumulator / FIXED_DT;
    this.callbacks.onRender(alpha, frameDt, this.currentFps);

    this.rafId = requestAnimationFrame(this.tick);
  };
}
