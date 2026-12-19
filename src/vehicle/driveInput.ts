/**
 * Pure TypeScript Drive Input State Machine (zero Three.js dependency).
 * Single source of truth for W (forward/brake-in-R), S (brake/reverse-in-R),
 * reverse delay timer (0.25 s), mutual exclusivity, and 35 km/h reverse governor.
 */

export interface DriveInputState {
  inReverse: boolean;
  reverseHoldTimer: number;
  forwardHoldTimer: number;
}

export interface DriveInputResult {
  throttle: number; // 0..1 forward throttle (ONLY when !inReverse)
  reverseThrottle: number; // 0..1 reverse throttle (ONLY when inReverse)
  brake: number; // 0..1 service brake opposing current travel
  autoHold: boolean; // true when stopped with brake held or pedals released on flat ground
  shiftedToReverse: boolean;
  shiftedToForward: boolean;
}

export const REVERSE_DELAY_SEC = 0.25;
export const REVERSE_MAX_KMH = 35;
export const REVERSE_ENTRY_MAX_KMH = 1.5;

export function createDriveInputState(): DriveInputState {
  return {
    inReverse: false,
    reverseHoldTimer: 0,
    forwardHoldTimer: 0,
  };
}

/**
 * Pure step function evaluating W/S pedals and signed forward speed `speedMs`.
 * Guarantees: W and S NEVER both accelerate in any gear!
 */
export function resolveDriveInput(
  state: DriveInputState,
  wPedal: number,
  sPedal: number,
  speedMs: number,
  dt: number
): DriveInputResult {
  const safeDt = Math.max(0, Math.min(0.05, dt));
  const w = Math.max(0, Math.min(1, wPedal));
  const s = Math.max(0, Math.min(1, sPedal));
  const speedKmh = speedMs * 3.6;

  let throttle = 0;
  let reverseThrottle = 0;
  let brake = 0;
  let autoHold = false;
  let shiftedToReverse = false;
  let shiftedToForward = false;

  if (!state.inReverse) {
    // FORWARD / NEUTRAL
    state.forwardHoldTimer = 0;

    if (s > 0.05) {
      // Brake ALWAYS wins when both W and S are held at once (throttle cut!)
      throttle = 0;
      if (speedKmh > REVERSE_ENTRY_MAX_KMH) {
        brake = s;
        state.reverseHoldTimer = 0;
      } else {
        // At rest: hold brake and count reverse delay timer only if W is not pressed
        brake = s;
        autoHold = true;
        if (w < 0.05) {
          state.reverseHoldTimer += safeDt;
          if (state.reverseHoldTimer >= REVERSE_DELAY_SEC) {
            state.inReverse = true;
            state.reverseHoldTimer = 0;
            shiftedToReverse = true;
            brake = 0;
            reverseThrottle = s;
            autoHold = false;
          }
        } else {
          state.reverseHoldTimer = 0;
        }
      }
    } else {
      state.reverseHoldTimer = 0;
      throttle = w;
      if (w < 0.02 && Math.abs(speedKmh) < 0.4) {
        autoHold = true;
      }
    }
  } else {
    // REVERSE GEAR (R)
    state.reverseHoldTimer = 0;

    if (w > 0.05) {
      // W ALWAYS brakes when moving backward, never adds reverse throttle!
      reverseThrottle = 0;
      if (speedKmh < -REVERSE_ENTRY_MAX_KMH) {
        brake = w;
        state.forwardHoldTimer = 0;
      } else {
        brake = w;
        autoHold = true;
        if (s < 0.05) {
          state.forwardHoldTimer += safeDt;
          if (state.forwardHoldTimer >= REVERSE_DELAY_SEC) {
            state.inReverse = false;
            state.forwardHoldTimer = 0;
            shiftedToForward = true;
            brake = 0;
            throttle = w;
            autoHold = false;
          }
        } else {
          state.forwardHoldTimer = 0;
        }
      }
    } else {
      state.forwardHoldTimer = 0;
      reverseThrottle = s;
      if (s < 0.02 && Math.abs(speedKmh) < 0.4) {
        autoHold = true;
      }
    }
  }

  return {
    throttle,
    reverseThrottle,
    brake,
    autoHold,
    shiftedToReverse,
    shiftedToForward,
  };
}
