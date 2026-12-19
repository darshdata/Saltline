import * as THREE from 'three';
import { CarCameraOffsets } from './carConfigs';

export type CameraMode = 'chase' | 'bumper' | 'hood' | 'cockpit' | 'orbit';

export const CAMERA_MODE_LABELS: Record<CameraMode, string> = {
  chase: 'Dynamic Chase',
  bumper: 'Low Bumper',
  hood: 'Hood',
  cockpit: 'Cockpit',
  orbit: 'Cinematic Orbit',
};

/**
 * Multi-angle speed-reactive camera controller cycling through:
 * 1. Dynamic Chase (spring lag, drift swing, 58deg -> 76deg FOV)
 * 2. Low Bumper (close asphalt speed rush)
 * 3. Hood / Cockpit (over-hood coastal curve view)
 * 4. Cinematic Orbit (slow 360deg sunset screenshot orbit)
 * Plus interactive mouse-drag/wheel Photo Mode (P) and Title Screen showcase orbit.
 */
export class ChaseCamera {
  private modeIndex = 0;
  private readonly modes: CameraMode[] = ['chase', 'bumper', 'hood', 'cockpit', 'orbit'];
  private carOffsets: CarCameraOffsets = {
    chase: [0, 2.02, 5.85],
    bumper: [0, 0.56, -2.35],
    hood: [0, 1.24, -0.22],
    cockpit: [-0.36, 1.12, -0.02],
  };

  private smoothTurnSwing = 0;
  private orbitAngle = 0.65;
  private photoMode = false;
  private titleShowcase = true;
  private garageTurntable = false;

  private photoYaw = 0.58;
  private photoPitch = 0.22;
  private photoDistance = 6.2;
  private dragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;

  private readonly smoothPos = new THREE.Vector3(0, 2.5, 7);
  private readonly smoothLookAt = new THREE.Vector3(0, 1, -5);
  private readonly scratchOffset = new THREE.Vector3();
  private readonly scratchLookOffset = new THREE.Vector3();
  private readonly desiredPos = new THREE.Vector3();
  private readonly desiredLookAt = new THREE.Vector3();

  private readonly onPointerDownBound: (e: PointerEvent) => void;
  private readonly onPointerMoveBound: (e: PointerEvent) => void;
  private readonly onPointerUpBound: () => void;
  private readonly onWheelBound: (e: WheelEvent) => void;

  constructor() {
    this.onPointerDownBound = this.handlePointerDown.bind(this);
    this.onPointerMoveBound = this.handlePointerMove.bind(this);
    this.onPointerUpBound = this.handlePointerUp.bind(this);
    this.onWheelBound = this.handleWheel.bind(this);

    window.addEventListener('pointerdown', this.onPointerDownBound);
    window.addEventListener('pointermove', this.onPointerMoveBound);
    window.addEventListener('pointerup', this.onPointerUpBound);
    window.addEventListener('wheel', this.onWheelBound, { passive: true });
  }

  public getMode(): CameraMode {
    return this.modes[this.modeIndex];
  }

  public getModeLabel(): string {
    return CAMERA_MODE_LABELS[this.modes[this.modeIndex]];
  }

  public cycleMode(): CameraMode {
    this.modeIndex = (this.modeIndex + 1) % this.modes.length;
    if (this.modes[this.modeIndex] === 'orbit') {
      this.orbitAngle = 0.72;
    }
    return this.modes[this.modeIndex];
  }

  public setPhotoMode(enabled: boolean): void {
    this.photoMode = enabled;
    this.dragging = false;
    if (enabled) {
      this.photoYaw = 0.62;
      this.photoPitch = 0.22;
      this.photoDistance = 6.2;
    }
  }

  public isPhotoMode(): boolean {
    return this.photoMode;
  }

  public setCarOffsets(offsets: CarCameraOffsets): void {
    this.carOffsets = offsets;
  }

  public setGarageTurntable(enabled: boolean): void {
    this.garageTurntable = enabled;
    if (enabled) this.orbitAngle = 0.68;
  }

  public setTitleShowcase(enabled: boolean): void {
    this.titleShowcase = enabled;
    if (!enabled) {
      this.orbitAngle = 0.65;
    }
  }

  public snapToTarget(targetPos: THREE.Vector3, targetQuat: THREE.Quaternion): void {
    this.smoothTurnSwing = 0;
    this.computeDesired(targetPos, targetQuat, 0, 0);
    this.smoothPos.copy(this.desiredPos);
    this.smoothLookAt.copy(this.desiredLookAt);
  }

  public update(
    camera: THREE.PerspectiveCamera,
    targetPos: THREE.Vector3,
    targetQuat: THREE.Quaternion,
    speedMetersPerSec: number,
    steeringInput: number,
    slipAngle: number,
    dt: number,
    joltY = 0,
    lookBehind = false,
    inTunnel = false,
    terrainHeightAt?: (x: number, z: number) => number
  ): void {
    const safeDt = Math.max(dt, 0.001);
    const mode = this.modes[this.modeIndex];
    const speedFactor = THREE.MathUtils.clamp(Math.abs(speedMetersPerSec) / 28, 0, 1);

    if (this.titleShowcase || this.garageTurntable || mode === 'orbit') {
      this.orbitAngle += safeDt * (this.garageTurntable ? 0.36 : this.titleShowcase ? 0.18 : 0.32);
    }

    // Critically damped gentle corner swing (no exaggerated left-right sway!)
    const targetSwing =
      !this.photoMode && !this.titleShowcase && !this.garageTurntable && mode === 'chase' && !lookBehind
        ? THREE.MathUtils.clamp((-steeringInput * 0.22 - slipAngle * 0.55) * speedFactor, -0.35, 0.35)
        : 0;
    this.smoothTurnSwing += (targetSwing - this.smoothTurnSwing) * Math.min(1, 6.5 * safeDt);

    this.computeDesired(targetPos, targetQuat, speedMetersPerSec, this.smoothTurnSwing, lookBehind);

    const isRigLocked =
      !this.photoMode &&
      !this.titleShowcase &&
      !this.garageTurntable &&
      (mode === 'bumper' || mode === 'hood' || mode === 'cockpit');
    const followAlpha = isRigLocked
      ? 1
      : this.photoMode
        ? 1 - Math.exp(-14.0 * safeDt)
        : mode === 'orbit' || this.titleShowcase || this.garageTurntable
          ? 1 - Math.exp(-5.0 * safeDt)
          : 1 - Math.exp(-9.5 * safeDt);
    const lookAlpha = isRigLocked
      ? 1
      : 1 - Math.exp(-13.5 * safeDt);

    this.smoothPos.lerp(this.desiredPos, followAlpha);
    this.smoothLookAt.lerp(this.desiredLookAt, lookAlpha);

    // Phase 7: Terrain LOS boom-shortening raycast + floor clearance (car is never occluded!)
    if (terrainHeightAt && !this.photoMode && mode !== 'bumper' && mode !== 'hood' && mode !== 'cockpit') {
      const lookX = this.smoothLookAt.x;
      const lookY = Math.max(this.smoothLookAt.y, targetPos.y + 1.2);
      const lookZ = this.smoothLookAt.z;
      const steps = 6;
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const sx = lookX + (this.smoothPos.x - lookX) * t;
        const sy = lookY + (this.smoothPos.y - lookY) * t;
        const sz = lookZ + (this.smoothPos.z - lookZ) * t;
        const gY = terrainHeightAt(sx, sz) + 0.65;
        if (sy < gY) {
          // Pull boom back toward car instead of pushing above a cut slope
          const safeT = Math.max(0.45, (s - 0.5) / steps);
          this.smoothPos.set(
            lookX + (this.smoothPos.x - lookX) * safeT,
            Math.max(lookY + (this.smoothPos.y - lookY) * safeT, gY + 0.25),
            lookZ + (this.smoothPos.z - lookZ) * safeT
          );
          break;
        }
      }
    }

    // Clamp against ground/terrain and stone tunnel ceiling (no clipping underground!)
    const terrainFloor =
      terrainHeightAt && !this.photoMode && mode !== 'bumper' && mode !== 'hood' && mode !== 'cockpit'
        ? terrainHeightAt(this.smoothPos.x, this.smoothPos.z) + 0.85
        : -Infinity;
    const minHeight = Math.max(
      targetPos.y + (!this.photoMode && mode === 'bumper' ? 0.50 : 0.65),
      terrainFloor
    );
    if (this.smoothPos.y < minHeight) {
      this.smoothPos.y = minHeight;
    }
    if (inTunnel && !this.photoMode) {
      const maxTunnelY = targetPos.y + 4.8;
      if (this.smoothPos.y > maxTunnelY) {
        this.smoothPos.y = maxTunnelY;
      }
    }

    camera.position.copy(this.smoothPos);
    camera.position.y += joltY;
    camera.lookAt(this.smoothLookAt);

    // Dynamic FOV widening
    const speedRatio = THREE.MathUtils.clamp(Math.abs(speedMetersPerSec) / 62, 0, 1);
    let targetFov: number;
    if (this.photoMode || this.titleShowcase || this.garageTurntable || mode === 'orbit') {
      targetFov = 50;
    } else if (mode === 'cockpit') {
      targetFov = 64 + speedRatio * 10;
    } else if (mode === 'bumper') {
      targetFov = 64 + speedRatio * 18;
    } else if (mode === 'hood') {
      targetFov = 62 + speedRatio * 14;
    } else {
      targetFov = 58 + speedRatio * 18;
    }

    if (Math.abs(camera.fov - targetFov) > 0.05) {
      camera.fov += (targetFov - camera.fov) * Math.min(1, 5.5 * safeDt);
      camera.updateProjectionMatrix();
    }
  }

  private computeDesired(
    targetPos: THREE.Vector3,
    targetQuat: THREE.Quaternion,
    speedMetersPerSec: number,
    turnSwing: number,
    lookBehind = false
  ): void {
    const mode = this.modes[this.modeIndex];
    const speedPull = THREE.MathUtils.clamp(Math.abs(speedMetersPerSec) / 62, 0, 1) * 0.9;

    if (lookBehind && !this.photoMode && !this.titleShowcase && !this.garageTurntable) {
      this.scratchOffset.set(0, 2.0, -5.8);
      this.scratchLookOffset.set(0, 0.85, 16.0);
    } else if (this.photoMode) {
      const cosP = Math.cos(this.photoPitch);
      this.scratchOffset.set(
        Math.sin(this.photoYaw) * cosP * this.photoDistance,
        0.75 + Math.sin(this.photoPitch) * this.photoDistance,
        Math.cos(this.photoYaw) * cosP * this.photoDistance
      );
      this.scratchLookOffset.set(0, 0.72, 0);
    } else if (this.titleShowcase || this.garageTurntable) {
      const r = this.garageTurntable ? 5.6 : 6.4;
      this.scratchOffset.set(
        Math.sin(this.orbitAngle) * r,
        this.garageTurntable ? 1.55 : 1.9,
        Math.cos(this.orbitAngle) * r
      );
      this.scratchLookOffset.set(0, 0.72, 0);
    } else if (mode === 'chase') {
      this.scratchOffset.set(
        this.carOffsets.chase[0] + turnSwing,
        this.carOffsets.chase[1],
        this.carOffsets.chase[2] + speedPull
      );
      this.scratchLookOffset.set(turnSwing * 0.25, 0.92, -8.5);
    } else if (mode === 'bumper') {
      this.scratchOffset.set(...this.carOffsets.bumper);
      this.scratchLookOffset.set(0, 0.62, -24.0);
    } else if (mode === 'hood') {
      this.scratchOffset.set(...this.carOffsets.hood);
      this.scratchLookOffset.set(0, 0.96, -22.0);
    } else if (mode === 'cockpit') {
      this.scratchOffset.set(...this.carOffsets.cockpit);
      this.scratchLookOffset.set(this.carOffsets.cockpit[0], 0.92, -16.0);
    } else {
      const orbitRadius = 6.2;
      this.scratchOffset.set(
        Math.sin(this.orbitAngle) * orbitRadius,
        1.85,
        Math.cos(this.orbitAngle) * orbitRadius
      );
      this.scratchLookOffset.set(0, 0.72, 0);
    }

    this.scratchOffset.applyQuaternion(targetQuat);
    this.scratchLookOffset.applyQuaternion(targetQuat);

    this.desiredPos.copy(targetPos).add(this.scratchOffset);
    this.desiredLookAt.copy(targetPos).add(this.scratchLookOffset);
  }

  private handlePointerDown(e: PointerEvent): void {
    if (!this.photoMode) return;
    this.dragging = true;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
  }

  private handlePointerMove(e: PointerEvent): void {
    if (!this.photoMode || !this.dragging) return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;

    this.photoYaw -= dx * 0.007;
    this.photoPitch = THREE.MathUtils.clamp(this.photoPitch + dy * 0.006, 0.02, 1.08);
  }

  private handlePointerUp(): void {
    this.dragging = false;
  }

  private handleWheel(e: WheelEvent): void {
    if (!this.photoMode) return;
    this.photoDistance = THREE.MathUtils.clamp(this.photoDistance + e.deltaY * 0.005, 3.2, 14.5);
  }

  public dispose(): void {
    window.removeEventListener('pointerdown', this.onPointerDownBound);
    window.removeEventListener('pointermove', this.onPointerMoveBound);
    window.removeEventListener('pointerup', this.onPointerUpBound);
    window.removeEventListener('wheel', this.onWheelBound);
  }
}
