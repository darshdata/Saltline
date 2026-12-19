import { VEHICLE_TUNING } from '../vehicle/tuning';

export interface InputState {
  /** Smoothed throttle input in [0, 1] */
  throttle: number;
  /** Smoothed brake/reverse input in [0, 1] */
  brake: number;
  /** Smoothed steering input in [-1, 1] (negative = left, positive = right) */
  steering: number;
  /** Smoothed handbrake input in [0, 1] */
  handbrake: number;
  /** Raw boolean key states */
  raw: {
    forward: boolean;
    backward: boolean;
    left: boolean;
    right: boolean;
    handbrake: boolean;
    lookBehind: boolean;
  };
}

export type InputAction =
  | 'reset'
  | 'cameraCycle'
  | 'headlights'
  | 'mute'
  | 'photoMode'
  | 'debugToggle'
  | 'garageToggle'
  | 'shiftUp'
  | 'shiftDown'
  | 'toggleTransmission'
  | 'pauseToggle'
  | 'debugLayersToggle'
  | 'tuningToggle'
  | 'propAuditToggle'
  | 'telemetryToggle'
  | 'audioDebugToggle';

/**
 * Tracks keyboard controls (WASD, Arrow keys, Space, R, C, H, M, P)
 * and provides smooth interpolated driving inputs for fixed-timestep physics.
 */
export class InputManager {
  private readonly pressedCodes = new Set<string>();
  private readonly actionQueues: Record<InputAction, boolean> = {
    reset: false,
    cameraCycle: false,
    headlights: false,
    mute: false,
    photoMode: false,
    debugToggle: false,
    garageToggle: false,
    shiftUp: false,
    shiftDown: false,
    toggleTransmission: false,
    pauseToggle: false,
    debugLayersToggle: false,
    tuningToggle: false,
    propAuditToggle: false,
    telemetryToggle: false,
    audioDebugToggle: false,
  };

  private touchState = {
    throttle: 0,
    brake: 0,
    steering: 0,
    handbrake: 0,
  };
  private prevGamepadBtns: boolean[] = [];

  public readonly state: InputState = {
    throttle: 0,
    brake: 0,
    steering: 0,
    handbrake: 0,
    raw: {
      forward: false,
      backward: false,
      left: false,
      right: false,
      handbrake: false,
      lookBehind: false,
    },
  };

  private readonly onKeyDownBound: (e: KeyboardEvent) => void;
  private readonly onKeyUpBound: (e: KeyboardEvent) => void;
  private readonly onBlurBound: () => void;

  constructor() {
    this.onKeyDownBound = this.handleKeyDown.bind(this);
    this.onKeyUpBound = this.handleKeyUp.bind(this);
    this.onBlurBound = this.handleBlur.bind(this);

    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    window.addEventListener('blur', this.onBlurBound);
  }

  /**
   * Advances smoothed analog axes using the fixed physics timestep.
   */
  public update(dt: number): void {
    const forward = this.isAnyPressed('KeyW', 'ArrowUp');
    const backward = this.isAnyPressed('KeyS', 'ArrowDown');
    const left = this.isAnyPressed('KeyA', 'ArrowLeft');
    const right = this.isAnyPressed('KeyD', 'ArrowRight');
    const handbrake = this.isAnyPressed('Space');
    const lookBehind = this.isAnyPressed('KeyV');

    // Poll Gamepad API (first connected controller with deadzone)
    let gpThrottle = 0;
    let gpBrake = 0;
    let gpSteer = 0;
    let gpHandbrake = 0;
    let gpLookBehind = false;
    const gamepads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : null;
    if (gamepads) {
      const gp = gamepads[0];
      if (gp) {
        const rawX = gp.axes[0] ?? 0;
        const dead = 0.12;
        if (Math.abs(rawX) > dead) {
          gpSteer = (Math.sign(rawX) * (Math.abs(rawX) - dead)) / (1 - dead);
        }
        gpThrottle = gp.buttons[7]?.value ?? 0; // RT
        gpBrake = gp.buttons[6]?.value ?? 0; // LT
        gpHandbrake = gp.buttons[0]?.pressed ? 1 : 0; // A / Cross
        gpLookBehind = Boolean(gp.buttons[3]?.pressed); // Y / Triangle

        const lb = Boolean(gp.buttons[4]?.pressed);
        const rb = Boolean(gp.buttons[5]?.pressed);
        if (lb && !this.prevGamepadBtns[4]) this.actionQueues.shiftDown = true;
        if (rb && !this.prevGamepadBtns[5]) this.actionQueues.shiftUp = true;
        this.prevGamepadBtns[4] = lb;
        this.prevGamepadBtns[5] = rb;
      }
    }

    this.state.raw.forward = forward || gpThrottle > 0.2 || this.touchState.throttle > 0.2;
    this.state.raw.backward = backward || gpBrake > 0.2 || this.touchState.brake > 0.2;
    this.state.raw.left = left || gpSteer < -0.2 || this.touchState.steering < -0.2;
    this.state.raw.right = right || gpSteer > 0.2 || this.touchState.steering > 0.2;
    this.state.raw.handbrake = handbrake || gpHandbrake > 0.5 || this.touchState.handbrake > 0.5;
    this.state.raw.lookBehind = lookBehind || gpLookBehind;

    const targetThrottle = Math.max(forward ? 1 : 0, gpThrottle, this.touchState.throttle);
    const targetBrake = Math.max(backward ? 1 : 0, gpBrake, this.touchState.brake);
    const kbSteer = (right ? 1 : 0) - (left ? 1 : 0);
    const targetSteering =
      Math.abs(gpSteer) > 0.01
        ? gpSteer
        : Math.abs(this.touchState.steering) > 0.01
          ? this.touchState.steering
          : kbSteer;
    const targetHandbrake = Math.max(handbrake ? 1 : 0, gpHandbrake, this.touchState.handbrake);

    this.state.throttle = moveTowards(
      this.state.throttle,
      targetThrottle,
      (targetThrottle > this.state.throttle ? 6.5 : 8.5) * dt
    );
    this.state.brake = moveTowards(
      this.state.brake,
      targetBrake,
      (targetBrake > this.state.brake ? 7.5 : 10.0) * dt
    );

    // Keyboard steering ramp: ~0.25s turn-in, faster ~0.15s return-to-centre
    const isReturning =
      targetSteering === 0 || Math.sign(targetSteering) !== Math.sign(this.state.steering);
    const steerRate = isReturning
      ? 1 / Math.max(0.05, VEHICLE_TUNING.returnTimeSec)
      : 1 / Math.max(0.05, VEHICLE_TUNING.turnInTimeSec);
    this.state.steering = moveTowards(this.state.steering, targetSteering, steerRate * dt);

    this.state.handbrake = moveTowards(
      this.state.handbrake,
      targetHandbrake,
      (targetHandbrake > this.state.handbrake ? 14.0 : 10.0) * dt
    );
  }

  public setTouchInput(throttle: number, brake: number, steering: number, handbrake: number): void {
    this.touchState.throttle = throttle;
    this.touchState.brake = brake;
    this.touchState.steering = steering;
    this.touchState.handbrake = handbrake;
  }

  /**
   * Consumes a single-press action trigger.
   */
  public consumeAction(action: InputAction): boolean {
    if (!this.actionQueues[action]) return false;
    this.actionQueues[action] = false;
    return true;
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    window.removeEventListener('blur', this.onBlurBound);
    this.pressedCodes.clear();
  }

  private isAnyPressed(...codes: string[]): boolean {
    for (let i = 0; i < codes.length; i++) {
      if (this.pressedCodes.has(codes[i])) return true;
    }
    return false;
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (
      e.code === 'Space' ||
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight' ||
      e.code === 'F3' ||
      e.code === 'F5' ||
      e.code === 'F6' ||
      e.code === 'F4' ||
      e.code === 'F7' ||
      e.code === 'F8'
    ) {
      e.preventDefault();
    }

    if (!e.repeat) {
      if (e.code === 'KeyR') this.actionQueues.reset = true;
      if (e.code === 'KeyC') this.actionQueues.cameraCycle = true;
      if (e.code === 'KeyH') this.actionQueues.headlights = true;
      if (e.code === 'KeyM') this.actionQueues.mute = true;
      if (e.code === 'KeyP') this.actionQueues.photoMode = true;
      if (e.code === 'F3') this.actionQueues.debugToggle = true;
      if (e.code === 'KeyG') this.actionQueues.garageToggle = true;
      if (e.code === 'KeyQ') this.actionQueues.shiftDown = true;
      if (e.code === 'KeyE') this.actionQueues.shiftUp = true;
      if (e.code === 'KeyT') this.actionQueues.toggleTransmission = true;
      if (e.code === 'Escape') this.actionQueues.pauseToggle = true;
      if (e.code === 'F5') this.actionQueues.debugLayersToggle = true;
      if (e.code === 'F6') this.actionQueues.tuningToggle = true;
      if (e.code === 'F4') this.actionQueues.propAuditToggle = true;
      if (e.code === 'F7') this.actionQueues.telemetryToggle = true;
      if (e.code === 'F8') this.actionQueues.audioDebugToggle = true;
    }

    this.pressedCodes.add(e.code);
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.pressedCodes.delete(e.code);
  }

  private handleBlur(): void {
    this.pressedCodes.clear();
    this.state.raw.forward = false;
    this.state.raw.backward = false;
    this.state.raw.left = false;
    this.state.raw.right = false;
    this.state.raw.handbrake = false;
  }
}

function moveTowards(current: number, target: number, maxDelta: number): number {
  if (Math.abs(target - current) <= maxDelta) return target;
  return current + Math.sign(target - current) * maxDelta;
}
