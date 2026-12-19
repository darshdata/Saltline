/**
 * Pure TypeScript Player Mode State Machine (zero Three.js dependency).
 * Shared directly by `src/main.ts` and `tests/onfoot.test.ts`.
 */

export type PlayerMode = 'OnFoot' | 'EnteringCar' | 'Driving' | 'ExitingCar';

export interface TransitionResult {
  changed: boolean;
  hint: string;
}

export const ENTER_CAR_DIST_M = 3.2;
export const EXIT_CAR_MAX_KMH = 5.0;
export const TRANSITION_DURATION_SEC = 0.65;

export class PlayerStateMachine {
  public mode: PlayerMode = 'Driving';
  public transitionTimer = 0;

  constructor(initialMode: PlayerMode = 'Driving') {
    this.mode = initialMode;
  }

  public get transitionAlpha(): number {
    if (this.mode !== 'EnteringCar' && this.mode !== 'ExitingCar') return this.mode === 'Driving' ? 1 : 0;
    const t = Math.max(0, Math.min(1, 1 - this.transitionTimer / TRANSITION_DURATION_SEC));
    return this.mode === 'EnteringCar' ? t : 1 - t;
  }

  public tryInteract(opts: {
    distToCarM: number;
    carSpeedKmh: number;
    isSwimming: boolean;
    isJumping: boolean;
  }): TransitionResult {
    if (this.mode === 'OnFoot') {
      if (opts.isSwimming) {
        return { changed: false, hint: 'Cannot enter car while swimming' };
      }
      if (opts.isJumping) {
        return { changed: false, hint: 'Land before entering the car' };
      }
      if (opts.distToCarM <= ENTER_CAR_DIST_M) {
        this.mode = 'EnteringCar';
        this.transitionTimer = TRANSITION_DURATION_SEC;
        return { changed: true, hint: '' };
      }
      return { changed: false, hint: '' };
    }

    if (this.mode === 'Driving') {
      if (Math.abs(opts.carSpeedKmh) > EXIT_CAR_MAX_KMH) {
        return { changed: false, hint: 'Stop the car to get out' };
      }
      this.mode = 'ExitingCar';
      this.transitionTimer = TRANSITION_DURATION_SEC;
      return { changed: true, hint: '' };
    }

    return { changed: false, hint: '' };
  }

  public update(dt: number): boolean {
    if (this.mode === 'EnteringCar' || this.mode === 'ExitingCar') {
      this.transitionTimer -= Math.max(0, dt);
      if (this.transitionTimer <= 0) {
        this.transitionTimer = 0;
        this.mode = this.mode === 'EnteringCar' ? 'Driving' : 'OnFoot';
        return true;
      }
    }
    return false;
  }
}
