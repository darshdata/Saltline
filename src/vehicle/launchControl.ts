/**
 * Pure TypeScript Launch Control State Machine (zero Three.js dependency).
 * Shared directly by `VehiclePhysics.ts` and `tests/launch.test.ts`.
 *
 * States: Off -> Armed -> Staged -> Launching -> Off
 */

export type LaunchState = 'Off' | 'Armed' | 'Staged' | 'Launching';

export interface LaunchConfig {
  launchRpm: number;
  clutchEngageSec: number;
  gripBoost: number; // launch TC peak traction multiplier
  maxLaunchSec: number;
}

export interface LaunchInput {
  speedMs: number;
  wPedal: number; // raw W 0..1
  sPedal: number; // raw S 0..1
  spaceHeld: number; // handbrake 0..1
  inReverse: boolean;
  gearNumber: number;
  dt: number;
}

export interface LaunchOutput {
  state: LaunchState;
  holdCarStill: boolean;
  targetStagedRpm: number;
  limiterPulse: boolean;
  clutchFactor: number; // 0..1 during launch ramp
  tractionScale: number; // launch TC multiplier (slightly higher straight-line grip)
  hudMessage: string;
  justLaunched: boolean;
  zeroToHundredFinished: boolean;
  lastZeroToHundredSec: number;
}

export const LAUNCH_ARM_MAX_KMH = 3.0;
export const LAUNCH_W_THRESHOLD = 0.9;

export class LaunchController {
  public state: LaunchState = 'Off';
  public launchTimer = 0;
  public wLiftTimer = 0;
  public goFlashTimer = 0;
  public zeroToHundredSec = 0;
  public bestZeroToHundredSec: number | null = null;
  private pulseClock = 0;

  public reset(): void {
    this.state = 'Off';
    this.launchTimer = 0;
    this.wLiftTimer = 0;
    this.goFlashTimer = 0;
  }

  public step(input: LaunchInput, cfg: LaunchConfig): LaunchOutput {
    const dt = Math.max(0, Math.min(0.05, input.dt));
    const speedKmh = Math.abs(input.speedMs) * 3.6;
    const spaceOn = input.spaceHeld > 0.5;
    const brakeOn = input.sPedal > 0.1;
    const fullW = input.wPedal >= LAUNCH_W_THRESHOLD;

    if (this.goFlashTimer > 0) this.goFlashTimer = Math.max(0, this.goFlashTimer - dt);
    this.pulseClock += dt;

    let justLaunched = false;
    let zeroToHundredFinished = false;
    let holdCarStill = false;
    let clutchFactor = 1.0;
    let tractionScale = 1.0;
    let limiterPulse = false;

    // Brake always aborts launch control (brake-wins safety rule)
    if (brakeOn || input.inReverse) {
      if (this.state !== 'Off') {
        this.reset();
      }
      return {
        state: 'Off',
        holdCarStill: false,
        targetStagedRpm: 0,
        limiterPulse: false,
        clutchFactor: 1,
        tractionScale: 1,
        hudMessage: '',
        justLaunched: false,
        zeroToHundredFinished: false,
        lastZeroToHundredSec: this.zeroToHundredSec,
      };
    }

    switch (this.state) {
      case 'Off':
        if (spaceOn && speedKmh < LAUNCH_ARM_MAX_KMH) {
          this.state = 'Armed';
        }
        break;

      case 'Armed':
        if (!spaceOn || speedKmh >= LAUNCH_ARM_MAX_KMH) {
          this.state = 'Off';
        } else if (fullW) {
          this.state = 'Staged';
          this.pulseClock = 0;
        }
        break;

      case 'Staged':
        holdCarStill = true;
        clutchFactor = 0;
        limiterPulse = Math.sin(this.pulseClock * 92) > 0;
        if (!fullW) {
          // Released W before Space -> abort cleanly
          this.state = 'Off';
          holdCarStill = false;
          clutchFactor = 1;
        } else if (!spaceOn) {
          // Released Space while W held -> LAUNCH!
          this.state = 'Launching';
          this.launchTimer = 0;
          this.wLiftTimer = 0;
          this.goFlashTimer = 1.4;
          this.zeroToHundredSec = 0;
          holdCarStill = false;
          justLaunched = true;
        }
        break;

      case 'Launching':
        this.launchTimer += dt;
        this.zeroToHundredSec += dt;
        clutchFactor = Math.min(1, this.launchTimer / Math.max(0.08, cfg.clutchEngageSec));
        tractionScale = cfg.gripBoost;

        if (input.wPedal < 0.25) {
          this.wLiftTimer += dt;
        } else {
          this.wLiftTimer = 0;
        }

        if (speedKmh >= 100.0) {
          zeroToHundredFinished = true;
          if (
            this.bestZeroToHundredSec === null ||
            this.zeroToHundredSec < this.bestZeroToHundredSec
          ) {
            this.bestZeroToHundredSec = this.zeroToHundredSec;
          }
          this.state = 'Off';
        } else if (
          this.launchTimer >= cfg.maxLaunchSec ||
          this.wLiftTimer > 0.3 ||
          input.gearNumber > 2
        ) {
          this.state = 'Off';
        }
        break;
    }

    const hudMessage =
      this.state === 'Staged'
        ? 'LAUNCH - RELEASE SPACE'
        : this.state === 'Armed'
          ? 'LAUNCH READY'
          : this.goFlashTimer > 0
            ? 'GO!'
            : '';

    return {
      state: this.state,
      holdCarStill,
      targetStagedRpm: this.state === 'Staged' ? cfg.launchRpm : 0,
      limiterPulse,
      clutchFactor,
      tractionScale,
      hudMessage,
      justLaunched,
      zeroToHundredFinished,
      lastZeroToHundredSec: this.zeroToHundredSec,
    };
  }
}
