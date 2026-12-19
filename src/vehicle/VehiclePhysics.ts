import * as THREE from 'three';
import {
  CHUNK_LENGTH,
  getStageAt,
  HighwaySpline,
  ClosestRoadPoint,
  MAX_CHUNK_INDEX,
  ROUTE_LENGTH,
  RouteStage,
} from '../world/HighwaySpline';
import { InputState } from '../core/InputManager';
import { CarHandlingConfig, CAR_HANDLING_CONFIGS } from './carConfigs';
import {
  computeSpeedSensitiveLockRad,
  evaluateTyreCurve,
  VEHICLE_TUNING,
} from './tuning';
import {
  CAR_DRIVETRAINS,
  CarDrivetrainConfig,
  computeEngineRpm,
  evaluateTorqueNm,
} from './cars';
import {
  createDriveInputState,
  resolveDriveInput,
  REVERSE_MAX_KMH,
} from './driveInput';
import {
  LaunchController,
  type LaunchConfig,
  type LaunchState,
} from './launchControl';
import {
  classifyOffroadSurface,
  MAX_OFFROAD_FROM_ROAD_M,
  type OffroadSurfaceType,
  OUT_OF_BOUNDS_RESET_SEC,
  SHALLOW_WATER_MAX_M,
  STUCK_RESET_SEC,
  SURFACE_PROPERTIES,
} from './offroad';
import type { Terrain } from '../world/Terrain';

export type GearLabel = 'R' | 'N' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8';
export type SurfaceType = OffroadSurfaceType;

export interface DriverAssists {
  abs: boolean;
  tcs: boolean;
  esc: boolean;
  steerAssist: boolean;
}

export interface VehiclePhysicsOptions {
  spline: HighwaySpline;
  terrain?: Terrain;
}

const SPAWN_DISTANCE = 12;
const START_BARRIER_STOP = 2.6;
const FINISH_BARRIER_STOP = ROUTE_LENGTH - 2.6;

/**
 * Arcade-sim free rigid-body vehicle physics running at 120 Hz fixed timestep:
 * - Independent longitudinal/lateral velocity + yaw angular dynamics
 * - Pacejka-lite lateral tyre forces with slip angles, load sensitivity & friction circle
 * - Dynamic longitudinal/lateral weight transfer (brake dive, accel squat, body roll)
 * - 4-wheel surface bump spring-damper suspension & surface grip (asphalt/painted/gravel/grass)
 * - 6-speed gearbox with auto/manual (Q/E), rev limiter, engine braking & AWD/RWD/FWD layout
 * - Toggleable ABS, TCS, ESC & steering self-centering assists
 * - Solid end barriers, guardrail scrape impulse, temporary impact shake & 4s stuck auto-recovery
 */
export class VehiclePhysics {
  public readonly position = new THREE.Vector3();
  public readonly prevPosition = new THREE.Vector3();
  public readonly quaternion = new THREE.Quaternion();
  public readonly prevQuaternion = new THREE.Quaternion();
  public readonly velocity = new THREE.Vector3();

  public speed = 0; // signed longitudinal forward speed (m/s)
  public lateralSpeed = 0; // local rightward slip speed (m/s)
  public yawRate = 0; // rad/s
  public slipAngle = 0;
  public frontSlipAngleDeg = 0;
  public rearSlipAngleDeg = 0;
  public lateralG = 0;
  public driftIntensity = 0;
  public smokeTrigger = 0; // gated rear-tire smoke/skid intensity [0, 1]
  private smokeHoldTimer = 0;
  public steeringAngle = 0;
  public wheelSpinAngle = 0;
  public pitch = 0;
  public roll = 0;
  public braking = false;
  public surfaceType: SurfaceType = 'asphalt';
  public surfaceRumble = 0;
  public isOffRoad = false;
  public outOfBounds = false;
  public outOfBoundsTimer = 0;
  public waterDepth = 0;
  private verticalVel = 0;
  private readonly terrain?: Terrain;
  private readonly terrainNormalScratch = new THREE.Vector3(0, 1, 0);
  public impactIntensity = 0; // pulse for collision sound/shake

  public distanceAlongRoad = SPAWN_DISTANCE;
  public currentChunkIndex = 0;
  public currentStage: RouteStage = getStageAt(SPAWN_DISTANCE);
  public elevation = 640;
  public gradient = 0;
  public curvature = 0;
  public inTunnel = false;
  public cameraJoltY = 0;
  public biomeWeights: [number, number, number, number] = [1, 0, 0, 0];
  public routeBiomeWeights: [number, number, number, number, number, number] = [1, 0, 0, 0, 0, 0];

  public guardrailScrapeIntensity = 0;
  public readonly guardrailScrapePos = new THREE.Vector3();

  // Individual vertical wheel travel offsets [FL, FR, RL, RR]
  public readonly wheelBumpOffsets: [number, number, number, number] = [0, 0, 0, 0];

  public gear: GearLabel = 'N';
  public gearNumber = 0;
  public rpm = 900;
  public rpmNormalized = 0.08;
  public redlineRpm = 7200;
  public limiterRpm = 7450;
  public onLimiter = false;
  public launchState: LaunchState = 'Off';
  public launchHudMessage = '';
  public launchZeroToHundredSec = 0;
  public bestZeroToHundredSec: number | null = null;
  private readonly launchController = new LaunchController();
  public isShifting = false;
  public downshiftBlip = false;
  public justShifted = false;
  public throttleLiftPop = false;
  public manualTransmission = false;
  public wetness = 0;

  public drivetrain: CarDrivetrainConfig = CAR_DRIVETRAINS.bmw_m4;

  public readonly assists: DriverAssists = {
    abs: true,
    tcs: true,
    esc: true,
    steerAssist: true,
  };

  private readonly driveState = createDriveInputState();
  private readonly spline: HighwaySpline;
  private readonly roadQuery: ClosestRoadPoint;
  private carConfig: CarHandlingConfig = CAR_HANDLING_CONFIGS.bmw_m4;
  private shiftCooldown = 0;
  private shiftTimer = 0;
  private limiterCutTimer = 0;
  private prevThrottle = 0;
  private stuckTimer = 0;
  private lastCheckpointDistance = SPAWN_DISTANCE;
  private impactShakeTimer = 0;

  private chassisBounceY = 0;
  private chassisBounceVel = 0;
  private bumpPitch = 0;
  private bumpRoll = 0;
  private longAccel = 0;
  private latAccel = 0;
  private prevSpeed = 0;

  private readonly forward = new THREE.Vector3(0, 0, -1);
  private readonly rightAxis = new THREE.Vector3(1, 0, 0);

  private readonly scratchPos = new THREE.Vector3();
  private readonly scratchTan = new THREE.Vector3();
  private readonly scratchRight = new THREE.Vector3();
  private readonly scratchNorm = new THREE.Vector3();
  private readonly scratchForward = new THREE.Vector3();
  private readonly scratchUp = new THREE.Vector3();
  private readonly scratchBasis = new THREE.Matrix4();
  private readonly scratchTargetQuat = new THREE.Quaternion();
  private readonly scratchLatVec = new THREE.Vector3();

  constructor(options: VehiclePhysicsOptions) {
    this.spline = options.spline;
    this.terrain = options.terrain;
    this.roadQuery = HighwaySpline.createQueryResult();
    this.reset(true);
  }

  public setCarConfig(cfg: CarHandlingConfig): void {
    this.carConfig = cfg;
    this.drivetrain = CAR_DRIVETRAINS[cfg.id];
    this.redlineRpm = this.drivetrain.redlineRpm;
    this.limiterRpm = this.drivetrain.limiterRpm;
  }

  public setWetness(wetFactor: number): void {
    this.wetness = THREE.MathUtils.clamp(wetFactor, 0, 1);
  }

  public toggleManualTransmission(): boolean {
    this.manualTransmission = !this.manualTransmission;
    return this.manualTransmission;
  }

  public shiftUp(): void {
    if (!this.manualTransmission) return;
    const maxG = this.drivetrain.gearRatios.length;
    if (this.gearNumber < maxG && this.shiftTimer <= 0) {
      this.gearNumber = Math.max(1, this.gearNumber + 1);
      this.gear = String(this.gearNumber) as GearLabel;
      this.justShifted = true;
      this.shiftTimer = this.drivetrain.shiftTimeSec;
      this.shiftCooldown = 0.22;
    }
  }

  public shiftDown(): void {
    if (!this.manualTransmission) return;
    if (this.gearNumber > -1 && this.shiftTimer <= 0) {
      this.gearNumber--;
      this.gear =
        this.gearNumber === -1
          ? 'R'
          : this.gearNumber === 0
            ? 'N'
            : (String(this.gearNumber) as GearLabel);
      this.downshiftBlip = true;
      this.shiftTimer = this.drivetrain.shiftTimeSec * 0.85;
      this.shiftCooldown = 0.22;
    }
  }

  public reset(initialSpawn = false): void {
    const rawTarget = initialSpawn ? SPAWN_DISTANCE : this.lastCheckpointDistance;
    const targetDistance = THREE.MathUtils.clamp(rawTarget, SPAWN_DISTANCE, ROUTE_LENGTH - 12);
    const centerChunk = THREE.MathUtils.clamp(
      Math.floor(targetDistance / CHUNK_LENGTH),
      0,
      MAX_CHUNK_INDEX
    );
    this.spline.ensureChunksAround(centerChunk, 3, 8);

    const startSample = this.spline.sampleAtDistance(
      targetDistance,
      this.scratchPos,
      this.scratchTan,
      this.scratchRight,
      this.scratchNorm
    );
    this.distanceAlongRoad = targetDistance;
    this.currentChunkIndex = centerChunk;
    this.currentStage = getStageAt(targetDistance);
    if (initialSpawn) this.lastCheckpointDistance = SPAWN_DISTANCE;
    this.elevation = this.scratchPos.y;
    this.gradient = startSample.gradient;
    this.curvature = startSample.curvature;
    this.inTunnel = startSample.inTunnel;
    this.biomeWeights = [...startSample.biomeWeights];
    this.routeBiomeWeights = [...startSample.routeBiomeWeights];

    const lateralOffset = initialSpawn ? 2.75 : 0;
    this.position.copy(this.scratchPos).addScaledVector(this.scratchRight, lateralOffset);
    this.prevPosition.copy(this.position);

    this.forward.copy(this.scratchTan).normalize();
    this.velocity.set(0, 0, 0);
    this.speed = 0;
    this.prevSpeed = 0;
    this.lateralSpeed = 0;
    this.yawRate = 0;
    this.slipAngle = 0;
    this.driftIntensity = 0;
    this.smokeTrigger = 0;
    this.smokeHoldTimer = 0;
    this.steeringAngle = 0;
    this.wheelSpinAngle = 0;
    this.pitch = 0;
    this.roll = 0;
    this.braking = false;
    this.surfaceType = 'asphalt';
    this.surfaceRumble = 0;
    this.impactIntensity = 0;
    this.driveState.inReverse = false;
    this.driveState.reverseHoldTimer = 0;
    this.driveState.forwardHoldTimer = 0;
    this.launchController.reset();
    this.launchState = 'Off';
    this.launchHudMessage = '';
    this.gear = 'N';
    this.gearNumber = 0;
    this.rpm = this.drivetrain.idleRpm;
    this.rpmNormalized = 0.0;
    this.onLimiter = false;
    this.isShifting = false;
    this.downshiftBlip = false;
    this.justShifted = false;
    this.throttleLiftPop = false;
    this.shiftCooldown = 0;
    this.shiftTimer = 0;
    this.limiterCutTimer = 0;
    this.guardrailScrapeIntensity = 0;
    this.stuckTimer = 0;
    this.impactShakeTimer = 0;
    this.longAccel = 0;
    this.latAccel = 0;

    this.chassisBounceY = 0;
    this.chassisBounceVel = 0;
    this.bumpPitch = 0;
    this.bumpRoll = 0;
    this.cameraJoltY = 0;
    this.wheelBumpOffsets[0] = 0;
    this.wheelBumpOffsets[1] = 0;
    this.wheelBumpOffsets[2] = 0;
    this.wheelBumpOffsets[3] = 0;

    this.alignQuaternionToRoad(this.scratchNorm);
    this.prevQuaternion.copy(this.quaternion);
  }

  public applyCollisionImpulse(impulse: THREE.Vector3): void {
    const magSq = impulse.lengthSq();
    if (magSq < 1e-6) return;

    const alongForward = impulse.dot(this.forward);
    this.speed = THREE.MathUtils.clamp(this.speed + alongForward * 0.68, -14, this.carConfig.maxSpeedMs);

    this.scratchRight.crossVectors(this.forward, this.roadQuery.normal).normalize();
    const latPush = impulse.dot(this.scratchRight);
    this.lateralSpeed += THREE.MathUtils.clamp(latPush * 0.42, -6, 6);
    this.position.addScaledVector(this.scratchRight, THREE.MathUtils.clamp(latPush * 0.035, -0.4, 0.4));
    this.impactShakeTimer = 0.35;
    this.impactIntensity = THREE.MathUtils.clamp(Math.sqrt(magSq) / 18, 0.2, 1.0);
  }

  public triggerImpactJolt(amount: number): void {
    this.chassisBounceVel -= amount * 0.65;
    this.cameraJoltY = Math.min(0.26, this.cameraJoltY + amount * 0.16);
    this.impactShakeTimer = Math.max(this.impactShakeTimer, 0.25);
    this.impactIntensity = Math.max(this.impactIntensity, THREE.MathUtils.clamp(amount, 0.2, 1.0));
  }

  public step(dt: number, input: InputState): void {
    this.prevPosition.copy(this.position);
    this.prevQuaternion.copy(this.quaternion);
    this.justShifted = false;
    this.downshiftBlip = false;
    this.throttleLiftPop = false;
    this.guardrailScrapeIntensity = 0;
    this.impactIntensity = 0;

    if (this.shiftCooldown > 0) this.shiftCooldown = Math.max(0, this.shiftCooldown - dt);
    if (this.shiftTimer > 0) this.shiftTimer = Math.max(0, this.shiftTimer - dt);
    this.isShifting = this.shiftTimer > 0;
    if (this.limiterCutTimer > 0) this.limiterCutTimer = Math.max(0, this.limiterCutTimer - dt);
    if (this.impactShakeTimer > 0) this.impactShakeTimer = Math.max(0, this.impactShakeTimer - dt);

    const { throttle: rawW, brake: rawS, steering, handbrake } = input;
    const drive = resolveDriveInput(this.driveState, rawW, rawS, this.speed, dt);
    if (drive.shiftedToReverse) {
      this.gearNumber = -1;
      this.gear = 'R';
      this.justShifted = true;
    } else if (drive.shiftedToForward && this.gearNumber === -1) {
      this.gearNumber = 1;
      this.gear = '1';
      this.justShifted = true;
    }
    const throttle = drive.throttle;
    const reverseThrottle = drive.reverseThrottle;
    const brake = drive.brake;

    // Launch control state machine (Off -> Armed -> Staged -> Launching -> Off)
    const launchCfg: LaunchConfig = {
      launchRpm: Math.round(this.drivetrain.redlineRpm * 0.67),
      clutchEngageSec: 0.18,
      gripBoost: this.carConfig.drivetrain === 'AWD' ? 1.18 : 1.06,
      maxLaunchSec: 5.0,
    };
    const lc = this.launchController.step(
      {
        speedMs: this.speed,
        wPedal: rawW,
        sPedal: rawS,
        spaceHeld: handbrake,
        inReverse: this.driveState.inReverse,
        gearNumber: this.gearNumber,
        dt,
      },
      launchCfg
    );
    this.launchState = lc.state;
    this.launchHudMessage = lc.hudMessage;
    this.launchZeroToHundredSec = lc.lastZeroToHundredSec;
    this.bestZeroToHundredSec = this.launchController.bestZeroToHundredSec;
    if (lc.justLaunched) {
      this.gearNumber = 1;
      this.gear = '1';
      this.justShifted = true;
    }
    if (this.prevThrottle > 0.6 && throttle < 0.2 && this.rpmNormalized > 0.55) {
      this.throttleLiftPop = true;
    }
    this.prevThrottle = throttle;

    // 1. Query closest road point & surface type (off-road enabled on BOTH sides!)
    this.spline.findClosestPoint(this.position, this.distanceAlongRoad, this.roadQuery);
    const hw = this.roadQuery.roadHalfWidth;
    const absLat = Math.abs(this.roadQuery.lateralOffset);
    this.isOffRoad = absLat > hw + 0.6;

    const groundNormal = this.terrainNormalScratch;
    let groundY = this.roadQuery.position.y;
    if (this.isOffRoad && this.terrain) {
      groundY = this.terrain.heightAt(this.position.x, this.position.z);
      this.terrain.normalAt(this.position.x, this.position.z, groundNormal);
    } else {
      groundNormal.copy(this.roadQuery.normal);
    }
    const roadNormal = groundNormal;

    this.surfaceType = classifyOffroadSurface(
      absLat,
      hw,
      groundY,
      0.0,
      groundNormal.y,
      this.currentStage.id
    );
    const surfProps = SURFACE_PROPERTIES[this.surfaceType];
    const wetGripScale =
      this.surfaceType === 'asphalt' || this.surfaceType === 'painted'
        ? THREE.MathUtils.lerp(1.0, 0.72, this.wetness)
        : 0.9;
    const surfaceGrip = surfProps.grip * wetGripScale;
    this.waterDepth = this.surfaceType === 'water' ? Math.max(0, -groundY) : 0;

    this.surfaceRumble = surfProps.rumble * THREE.MathUtils.clamp(Math.abs(this.speed) / 20, 0, 1);

    // 2. Speed-sensitive steering lock (~30 deg at 0-40 km/h -> ~3.2 deg at 180 km/h)
    //    with internal low-pass smoothing so short taps never spike wheel lock.
    const absSpeed = Math.abs(this.speed);
    const maxLockRad = computeSpeedSensitiveLockRad(this.speed, VEHICLE_TUNING);
    let steerCmd = steering;

    // Gentle target-yaw ESC counter-steer ONLY past 12 deg slip (no zero-crossing feedback wobble!)
    const escThresholdRad = (VEHICLE_TUNING.escSlipThresholdDeg * Math.PI) / 180;
    if (
      this.assists.esc &&
      VEHICLE_TUNING.escEnabled &&
      handbrake < 0.1 &&
      Math.abs(this.slipAngle) > escThresholdRad &&
      absSpeed > 6
    ) {
      const excessSlip = Math.sign(this.slipAngle) * (Math.abs(this.slipAngle) - escThresholdRad);
      steerCmd += THREE.MathUtils.clamp(excessSlip * VEHICLE_TUNING.escCounterSteer * 1.8, -0.28, 0.28);
    }

    const targetWheelAngle = -THREE.MathUtils.clamp(steerCmd, -1, 1) * maxLockRad;
    this.steeringAngle +=
      (targetWheelAngle - this.steeringAngle) *
      Math.min(1, VEHICLE_TUNING.steeringSmoothHz * dt);

    // 3. Real engine torque curve -> wheel torque via gearRatio * finalDrive * eff / wheelRadius
    const dtCfg = this.drivetrain;
    const mass = dtCfg.massKg;
    const gravity = 9.81;
    const slopeGrad = this.isOffRoad ? THREE.MathUtils.clamp(this.forward.y, -0.85, 0.85) : this.roadQuery.gradient;
    const slopeAccel = -gravity * slopeGrad * (this.isOffRoad ? 0.92 : 0.55);

    const maxMu = 1.24 * this.carConfig.grip * surfaceGrip;
    const normLoad = mass * gravity;
    const downforce = VEHICLE_TUNING.downforceCoeff * this.speed * this.speed;
    const totalVerticalLoad = normLoad + downforce;
    const maxLongForce = normLoad * maxMu * lc.tractionScale;
    const maxBrakeForce = totalVerticalLoad * maxMu * 0.94;

    // Torque cut during shift & rev limiter stutter
    const engineTorque = evaluateTorqueNm(dtCfg, this.rpm);
    let driveForce = 0;
    if (throttle > 0.01 && !this.isShifting && !this.driveState.inReverse) {
      const limiterActive = this.onLimiter && this.limiterCutTimer > 0;
      const cutFactor = limiterActive ? 0.05 : 1.0;

      const gIdx = Math.max(0, Math.min(dtCfg.gearRatios.length - 1, Math.max(1, this.gearNumber) - 1));
      const ratio = dtCfg.gearRatios[gIdx];
      const wheelTorque = engineTorque * ratio * dtCfg.finalDrive * dtCfg.drivetrainEff;
      driveForce = throttle * (wheelTorque / dtCfg.wheelRadius) * cutFactor * lc.clutchFactor;

      if (this.assists.tcs) {
        driveForce = THREE.MathUtils.clamp(driveForce, 0, maxLongForce * 0.90);
      }
    } else if (reverseThrottle > 0.01 && this.driveState.inReverse) {
      // Gentle sports-car reverse acceleration with smooth 35 km/h governor
      const revMaxMs = REVERSE_MAX_KMH / 3.6;
      const revRatio = Math.max(0, 1 - Math.abs(Math.min(0, this.speed)) / revMaxMs);
      driveForce = -reverseThrottle * mass * 5.2 * revRatio;
    } else if (absSpeed > 0.6 && !this.isShifting) {
      // Engine braking on throttle lift (both forward and reverse)
      driveForce = -Math.sign(this.speed) * mass * (0.95 + this.rpmNormalized * 1.45);
    }

    let brakeForce = 0;
    if (brake > 0.01 && absSpeed > 0.08) {
      // Strong sports-car braking opposing current direction of travel (works in BOTH forward and reverse!)
      const brakeDir = -Math.sign(this.speed);
      const rawBrakeMag = brake * maxBrakeForce * this.carConfig.brakeFactor;
      const clampedMag = this.assists.abs ? Math.min(rawBrakeMag, maxBrakeForce) : rawBrakeMag;
      brakeForce = brakeDir * clampedMag;
    }

    const hbForce =
      handbrake > 0.01 && absSpeed > 0.2
        ? -Math.sign(this.speed) * handbrake * mass * 13.0
        : 0;

    // Realistic quadratic aerodynamic drag (0.5 * rho * CdA * v^2) + surface rolling resistance
    const rollingDrag = surfProps.rollingResistance * normLoad * (absSpeed > 0.15 ? 1 : 0);
    const waterDrag = this.waterDepth > 0 ? this.waterDepth * mass * 6.5 * absSpeed : 0;
    const dragForce =
      -(0.5 * 1.225 * dtCfg.dragAreaCdA * absSpeed * absSpeed + rollingDrag + waterDrag + 160) *
      Math.sign(this.speed) *
      (absSpeed > 0.05 ? 1 : 0);
    const totalFx = driveForce + brakeForce + hbForce + dragForce + mass * slopeAccel;

    this.speed += (totalFx / mass) * dt;
    const maxSpeedMs = dtCfg.topSpeedKmh / 3.6;
    this.speed = THREE.MathUtils.clamp(this.speed, -(REVERSE_MAX_KMH / 3.6) - 0.5, maxSpeedMs);
    if (lc.holdCarStill) {
      this.speed = 0;
    } else if (drive.autoHold && Math.abs(slopeAccel) < 1.2) {
      this.speed = 0;
    } else if (absSpeed < 0.08 && throttle < 0.02 && reverseThrottle < 0.02 && Math.abs(slopeAccel) < 0.25) {
      this.speed = 0;
    }

    // Dynamic longitudinal load transfer
    const rawLongAccel = (this.speed - this.prevSpeed) / Math.max(dt, 1e-4);
    this.longAccel += (rawLongAccel - this.longAccel) * Math.min(1, 10 * dt);
    this.prevSpeed = this.speed;

    // 4. Saturating tyre model + aerodynamic downforce + understeer-biased balance
    const Lf = 1.38;
    const Lr = 1.38;
    const loadTransferLong = THREE.MathUtils.clamp((this.longAccel / gravity) * 0.16, -0.20, 0.20);
    // Neutral-to-rear weight bias (48% F / 52% R) prevents snap-oversteer at high speed
    const loadF = totalVerticalLoad * (0.48 - loadTransferLong);
    const loadR = totalVerticalLoad * (0.52 + loadTransferLong);

    // Load sensitivity & explicit rear >= front grip balance
    const sens = VEHICLE_TUNING.loadSensitivity;
    const muF =
      maxMu * VEHICLE_TUNING.frontGripBias * (1.0 - (loadF / totalVerticalLoad - 0.5) * sens);
    let muR =
      maxMu * VEHICLE_TUNING.rearGripBias * (1.0 - (loadR / totalVerticalLoad - 0.5) * sens);

    // Intentional drift triggers ONLY:
    // (a) Handbrake (Space)
    if (handbrake > 0.1) {
      muR *= THREE.MathUtils.lerp(1.0, VEHICLE_TUNING.handbrakeRearGripMult, handbrake);
    }
    // (b) Lift-off oversteer mid-corner at high steering angle
    if (this.prevThrottle < 0.15 && Math.abs(steering) > 0.65 && absSpeed > 18) {
      muR *= 1.0 - VEHICLE_TUNING.liftOffOversteerDrop;
    }
    // (c) Deliberate power-oversteer in low gears (1-2)
    if (
      this.carConfig.drivetrain === 'RWD' &&
      this.gearNumber >= 1 &&
      this.gearNumber <= 2 &&
      throttle > 0.8 &&
      Math.abs(steering) > 0.45 &&
      absSpeed > 6
    ) {
      muR *= 1.0 - VEHICLE_TUNING.powerOversteerDrop;
    }

    let FyF = 0;
    let FyR = 0;
    if (absSpeed > 0.4) {
      const vxSafe = Math.max(Math.abs(this.speed), 3.0);
      const steerRad = -this.steeringAngle; // positive = turning right
      const alphaF =
        Math.atan2(this.lateralSpeed + this.yawRate * Lf, vxSafe) -
        steerRad * Math.sign(this.speed);
      const alphaR = Math.atan2(this.lateralSpeed - this.yawRate * Lr, vxSafe);

      // Saturating curve (peak ~7.5 deg, plateau ~88%, no cliff!)
      FyF = -loadF * muF * evaluateTyreCurve(alphaF, VEHICLE_TUNING);
      FyR = -loadR * muR * evaluateTyreCurve(alphaR, VEHICLE_TUNING);

      if (this.carConfig.drivetrain === 'AWD') {
        FyR *= 1.05;
      }

      // Friction circle clamping
      const fxPerAxle = Math.abs(driveForce + brakeForce) * 0.5;
      const capF = Math.sqrt(
        Math.max(1, (loadF * muF) ** 2 - Math.min(fxPerAxle, loadF * muF * 0.82) ** 2)
      );
      const capR = Math.sqrt(
        Math.max(1, (loadR * muR) ** 2 - Math.min(fxPerAxle, loadR * muR * 0.82) ** 2)
      );
      FyF = THREE.MathUtils.clamp(FyF, -capF, capF);
      FyR = THREE.MathUtils.clamp(FyR, -capR, capR);

      // Yaw dynamics with OVERSTEER-ONLY ESC (never cancels driver-intended turn-in!)
      let yawTorque = FyF * Lf - FyR * Lr;
      const desiredYawRate = (Math.tan(steerRad) * this.speed) / (Lf + Lr);
      if (this.assists.esc && VEHICLE_TUNING.escEnabled && handbrake < 0.1) {
        const yawMag = Math.abs(this.yawRate);
        const desMag = Math.abs(desiredYawRate);
        const sameDir = this.yawRate * desiredYawRate >= 0;
        const isOversteering = !sameDir || yawMag > desMag * 1.05;
        if (isOversteering || Math.abs(this.slipAngle) > escThresholdRad) {
          const yawError = this.yawRate - desiredYawRate;
          yawTorque -= yawError * mass * VEHICLE_TUNING.yawDamping * VEHICLE_TUNING.escStrength;
        }
      } else {
        yawTorque -= this.yawRate * mass * 0.45;
      }

      const Iz = mass * 2.15;
      this.yawRate += (yawTorque / Iz) * dt;
      // Lighter passive yaw decay while steering is held so high-speed turns bite crisply;
      // firmer decay when releasing steering so the car settles dead straight with zero wobble.
      const passiveDecay = Math.abs(steering) > 0.08 ? 0.22 : 0.65;
      this.yawRate *= Math.exp(-VEHICLE_TUNING.yawDamping * passiveDecay * dt);

      // Low-speed kinematic blend (< 30 km/h) so U-turns & hairpins turn cleanly in ~10 m without sliding
      if (absSpeed < 8.5 && handbrake < 0.25) {
        const kinBlend = 1 - absSpeed / 8.5;
        this.yawRate = THREE.MathUtils.lerp(this.yawRate, desiredYawRate, kinBlend * 0.85);
        this.lateralSpeed *= Math.exp(-6.0 * kinBlend * dt);
      }

      const latAcc = (FyF + FyR) / mass - this.yawRate * this.speed;
      this.latAccel += (latAcc - this.latAccel) * Math.min(1, 10 * dt);
      this.lateralSpeed += latAcc * dt;
      this.lateralSpeed *= Math.exp(-VEHICLE_TUNING.lateralDamping * dt);

      this.slipAngle = Math.atan2(this.lateralSpeed, Math.max(Math.abs(this.speed), 3.0));
      this.frontSlipAngleDeg = (alphaF * 180) / Math.PI;
      this.rearSlipAngleDeg = (alphaR * 180) / Math.PI;
      this.lateralG = this.latAccel / 9.81;
    } else {
      this.yawRate *= 0.85;
      this.lateralSpeed *= 0.85;
      this.slipAngle *= 0.85;
      this.frontSlipAngleDeg = 0;
      this.rearSlipAngleDeg = 0;
      this.lateralG = 0;
      this.latAccel *= 0.85;
    }

    // 5. Integrate chassis heading & world position
    this.forward.addScaledVector(roadNormal, -this.forward.dot(roadNormal)).normalize();
    if (Math.abs(this.yawRate) > 1e-5) {
      this.forward.applyAxisAngle(roadNormal, -this.yawRate * dt).normalize();
    }
    this.rightAxis.crossVectors(this.forward, roadNormal).normalize();

    this.velocity
      .copy(this.forward)
      .multiplyScalar(this.speed)
      .addScaledVector(this.rightAxis, this.lateralSpeed);
    this.position.addScaledVector(this.velocity, dt);

    // 6. Re-query road & enforce solid barriers
    this.spline.findClosestPoint(this.position, this.distanceAlongRoad, this.roadQuery);

    if (this.roadQuery.distance < START_BARRIER_STOP) {
      this.spline.sampleAtDistance(START_BARRIER_STOP, this.scratchPos, this.scratchTan, this.scratchRight, this.scratchNorm);
      this.position.copy(this.scratchPos).addScaledVector(this.scratchRight, this.roadQuery.lateralOffset);
      if (this.speed < 0) {
        if (Math.abs(this.speed) > 4) this.triggerImpactJolt(0.5);
        this.speed = 0;
      }
      this.roadQuery.distance = START_BARRIER_STOP;
      this.roadQuery.position.copy(this.scratchPos);
      this.roadQuery.tangent.copy(this.scratchTan);
      this.roadQuery.right.copy(this.scratchRight);
      this.roadQuery.normal.copy(this.scratchNorm);
    } else if (this.roadQuery.distance > FINISH_BARRIER_STOP) {
      this.spline.sampleAtDistance(FINISH_BARRIER_STOP, this.scratchPos, this.scratchTan, this.scratchRight, this.scratchNorm);
      this.position.copy(this.scratchPos).addScaledVector(this.scratchRight, this.roadQuery.lateralOffset);
      if (this.speed > 0) {
        if (Math.abs(this.speed) > 4) this.triggerImpactJolt(0.6);
        this.speed = 0;
      }
      this.roadQuery.distance = FINISH_BARRIER_STOP;
      this.roadQuery.position.copy(this.scratchPos);
      this.roadQuery.tangent.copy(this.scratchTan);
      this.roadQuery.right.copy(this.scratchRight);
      this.roadQuery.normal.copy(this.scratchNorm);
    }

    // Track stage checkpoint for R reset
    const stageStart = getStageAt(this.roadQuery.distance).startDistance;
    if (stageStart > this.lastCheckpointDistance) {
      this.lastCheckpointDistance = Math.max(SPAWN_DISTANCE, stageStart + 12);
    }

    this.distanceAlongRoad = THREE.MathUtils.clamp(this.roadQuery.distance, 0, ROUTE_LENGTH);
    this.currentChunkIndex = THREE.MathUtils.clamp(Math.floor(this.distanceAlongRoad / CHUNK_LENGTH), 0, MAX_CHUNK_INDEX);
    this.currentStage = getStageAt(this.distanceAlongRoad);
    this.elevation = this.roadQuery.position.y;
    this.gradient = this.roadQuery.gradient;
    this.curvature = this.roadQuery.curvature;
    this.inTunnel = this.roadQuery.inTunnel;
    this.biomeWeights = this.roadQuery.biomeWeights;
    this.routeBiomeWeights = this.roadQuery.routeBiomeWeights;

    // Guardrail / Road-edge boundary: keep the car strictly on the road on both sides
    const maxLat = this.roadQuery.roadHalfWidth - 1.05;
    if (Math.abs(this.roadQuery.lateralOffset) > maxLat) {
      const sideSign = Math.sign(this.roadQuery.lateralOffset);
      const clampedLat = sideSign * maxLat;
      this.position.addScaledVector(this.roadQuery.right, clampedLat - this.roadQuery.lateralOffset);

      const outDot = this.forward.dot(this.roadQuery.right);
      if (outDot * sideSign > 0) {
        this.forward.addScaledVector(this.roadQuery.right, -outDot * 0.85).normalize();
        this.speed *= 0.94;
      }
      this.lateralSpeed *= -0.35;
      if (absSpeed > 10) {
        this.guardrailScrapeIntensity = THREE.MathUtils.clamp((absSpeed - 10) / 40, 0.2, 1);
        this.guardrailScrapePos
          .copy(this.position)
          .addScaledVector(this.roadQuery.right, sideSign * 0.92)
          .addScaledVector(this.roadQuery.normal, 0.45);
        this.impactShakeTimer = 0.16;
      }
      this.roadQuery.lateralOffset = clampedLat;
    }

    // Out-of-bounds recovery (deep water > 0.4 m or > 310 m from road -> reset after 3 s)
    const inDeepWater = this.waterDepth > SHALLOW_WATER_MAX_M;
    const tooFarOffRoad = Math.abs(this.roadQuery.lateralOffset) > MAX_OFFROAD_FROM_ROAD_M;
    this.outOfBounds = inDeepWater || tooFarOffRoad;
    if (this.outOfBounds) {
      this.outOfBoundsTimer += dt;
      if (inDeepWater) this.speed *= Math.exp(-3.5 * dt);
      if (this.outOfBoundsTimer >= OUT_OF_BOUNDS_RESET_SEC) {
        this.outOfBoundsTimer = 0;
        this.reset(false);
        return;
      }
    } else {
      this.outOfBoundsTimer = 0;
    }

    // Automatic recovery if stuck for > 5s
    if (absSpeed < 0.8 && (throttle > 0.4 || brake > 0.4) && this.distanceAlongRoad > 20) {
      this.stuckTimer += dt;
      if (this.stuckTimer > STUCK_RESET_SEC) {
        this.stuckTimer = 0;
        this.reset(false);
        return;
      }
    } else {
      this.stuckTimer = 0;
    }

    // 7. 4-wheel surface bump spring-damper suspension
    const halfBase = 1.38;
    const halfTrack = 0.88;
    const flBump = this.spline.sampleSurfaceBump(this.roadQuery.distance + halfBase, this.roadQuery.lateralOffset - halfTrack);
    const frBump = this.spline.sampleSurfaceBump(this.roadQuery.distance + halfBase, this.roadQuery.lateralOffset + halfTrack);
    const rlBump = this.spline.sampleSurfaceBump(this.roadQuery.distance - halfBase, this.roadQuery.lateralOffset - halfTrack);
    const rrBump = this.spline.sampleSurfaceBump(this.roadQuery.distance - halfBase, this.roadQuery.lateralOffset + halfTrack);

    this.wheelBumpOffsets[0] = flBump;
    this.wheelBumpOffsets[1] = frBump;
    this.wheelBumpOffsets[2] = rlBump;
    this.wheelBumpOffsets[3] = rrBump;

    // Critically damped suspension (zeta ≈ 1.05): eliminates bounce & road-bump wobble
    const avgTargetY = (flBump + frBump + rlBump + rrBump) * 0.25;
    const springForce = (avgTargetY - this.chassisBounceY) * 160 - this.chassisBounceVel * 26.5;
    this.chassisBounceVel += springForce * dt;
    this.chassisBounceY = THREE.MathUtils.clamp(this.chassisBounceY + this.chassisBounceVel * dt, -0.14, 0.14);
    this.cameraJoltY =
      this.chassisBounceY * 0.25 +
      (this.impactShakeTimer > 0 ? Math.sin(this.impactShakeTimer * 85) * this.impactShakeTimer * 0.12 : 0);

    // Tiny cosmetic bump pitch/roll only (zero road-noise steering force)
    const targetBumpPitch = (flBump + frBump - (rlBump + rrBump)) * 0.08;
    const targetBumpRoll = (flBump + rlBump - (frBump + rrBump)) * 0.06;
    this.bumpPitch += (targetBumpPitch - this.bumpPitch) * Math.min(1, 18 * dt);
    this.bumpRoll += (targetBumpRoll - this.bumpRoll) * Math.min(1, 18 * dt);

    // Follow road height on asphalt, or Terrain.heightAt(x, z) with airborne gravity off-road
    if (this.isOffRoad && this.terrain) {
      const targetGroundY = this.terrain.heightAt(this.position.x, this.position.z);
      if (this.position.y > targetGroundY + 0.08) {
        this.verticalVel -= 9.81 * dt;
        this.position.y += this.verticalVel * dt;
        if (this.position.y <= targetGroundY) {
          this.position.y = targetGroundY;
          this.verticalVel = 0;
        }
      } else {
        this.verticalVel = 0;
        this.position.y = targetGroundY + this.chassisBounceY;
      }
    } else {
      this.verticalVel = 0;
      this.scratchLatVec.copy(this.roadQuery.position).addScaledVector(this.roadQuery.right, this.roadQuery.lateralOffset);
      this.position.y = this.scratchLatVec.y + this.chassisBounceY;
    }

    this.updateGearboxAndRpm(dt, this.driveState.inReverse ? reverseThrottle : throttle);
    if (lc.state === 'Staged') {
      const targetRpm = lc.targetStagedRpm + (lc.limiterPulse ? -90 : 50);
      this.rpm += (targetRpm - this.rpm) * Math.min(1, 20 * dt);
      this.rpmNormalized = THREE.MathUtils.clamp(
        (this.rpm - this.drivetrain.idleRpm) /
          Math.max(100, this.drivetrain.redlineRpm - this.drivetrain.idleRpm),
        0,
        1
      );
      this.onLimiter = lc.limiterPulse;
    }

    // Strict rear-tire drift smoke & skid trigger:
    // ONLY above 35 km/h with rear slip > 14 deg, OR handbrake above 12 km/h, sustained > 0.25 s.
    const speedKmh = absSpeed * 3.6;
    const isHbDrift = handbrake > 0.25 && speedKmh > 12;
    const isSlipDrift =
      speedKmh > VEHICLE_TUNING.smokeMinSpeedKmh &&
      Math.abs(this.rearSlipAngleDeg) > VEHICLE_TUNING.smokeMinRearSlipDeg;
    const smokeCondition = isHbDrift || isSlipDrift;
    if (smokeCondition) {
      this.smokeHoldTimer += dt;
    } else {
      this.smokeHoldTimer = 0;
    }

    const smokeTarget =
      this.smokeHoldTimer > VEHICLE_TUNING.smokeHoldSec
        ? THREE.MathUtils.clamp(
            Math.max(
              isHbDrift ? handbrake * 0.85 : 0,
              Math.abs(this.rearSlipAngleDeg) / 26
            ),
            0,
            1
          )
        : 0;
    this.smokeTrigger +=
      (smokeTarget - this.smokeTrigger) * Math.min(1, (smokeTarget > this.smokeTrigger ? 6.0 : 14.0) * dt);
    if (smokeTarget === 0 && this.smokeTrigger < 0.02) this.smokeTrigger = 0;

    // Keep driftIntensity synced cleanly to the gated drift state
    this.driftIntensity = this.smokeTrigger;

    this.wheelSpinAngle -= (this.speed / 0.34) * dt;
    this.braking = brake > 0.05 || handbrake > 0.05;

    // Clamped sports-car body roll (max ~3 deg = 0.052 rad) & brake pitch (max ~2 deg = 0.035 rad)
    const targetRoll = THREE.MathUtils.clamp(this.latAccel * 0.0038, -0.052, 0.052) + this.bumpRoll;
    const targetPitch = THREE.MathUtils.clamp(this.longAccel * 0.0024, -0.035, 0.028) + this.bumpPitch;
    this.roll += (targetRoll - this.roll) * Math.min(1, 11 * dt);
    this.pitch += (targetPitch - this.pitch) * Math.min(1, 11 * dt);

    this.alignQuaternionToRoad(groundNormal);
  }

  private updateGearboxAndRpm(dt: number, throttle: number): void {
    const dtCfg = this.drivetrain;
    const idleRpm = dtCfg.idleRpm;
    const redlineRpm = dtCfg.redlineRpm;
    const limiterRpm = dtCfg.limiterRpm;
    const maxGear = dtCfg.gearRatios.length;

    // Compute real engine RPM from wheel speed x gear ratio x final drive (+ clutch slip at launch)
    if (this.gearNumber === -1) {
      const wheelBased = computeEngineRpm(this.speed, -1, dtCfg);
      const target = Math.max(idleRpm + throttle * 1600, wheelBased);
      this.rpm += (Math.min(limiterRpm, target) - this.rpm) * Math.min(1, 18 * dt);
    } else if (this.gearNumber === 0) {
      const target = idleRpm + throttle * (redlineRpm - idleRpm) * 0.65;
      this.rpm += (target - this.rpm) * Math.min(1, 12 * dt);
    } else {
      const wheelBasedRpm = computeEngineRpm(this.speed, this.gearNumber, dtCfg);
      // Smooth clutch-slip launch floor in 1st gear below ~2400 rpm
      const clutchFloor = this.gearNumber === 1 ? idleRpm + throttle * 2100 : idleRpm;
      const targetRpm = Math.max(clutchFloor, wheelBasedRpm);
      const followHz = this.isShifting ? 14 : 24;
      this.rpm += (targetRpm - this.rpm) * Math.min(1, followHz * dt);
    }

    // Rev limiter stutter clamp
    if (this.rpm >= redlineRpm + 80) {
      this.onLimiter = true;
      if (this.limiterCutTimer <= 0) this.limiterCutTimer = 0.055;
      if (this.rpm > limiterRpm) this.rpm = limiterRpm - 90;
    } else {
      this.onLimiter = false;
    }

    // Automatic shifting (7 or 8 gears!)
    // Never overwrite driveState.inReverse here — driveInput.ts is the single source of truth for R!
    if (!this.manualTransmission) {
      if (this.driveState.inReverse || this.speed < -0.4) {
        this.gearNumber = -1;
        this.gear = 'R';
      } else if (this.speed < 0.2 && throttle < 0.05) {
        this.gearNumber = 0;
        this.gear = 'N';
      } else {
        if (this.gearNumber <= 0) {
          this.gearNumber = 1;
          this.gear = '1';
        }

        if (this.shiftCooldown <= 0 && !this.isShifting) {
          // Upshift near 92-95% redline at full throttle, earlier at part throttle
          const upshiftRatio = THREE.MathUtils.lerp(0.62, 0.945, throttle);
          const upshiftRpm = idleRpm + (redlineRpm - idleRpm) * upshiftRatio;

          // Downshift below ~36-42% (kickdown higher under heavy throttle)
          const downshiftRatio = THREE.MathUtils.lerp(0.30, 0.44, throttle);
          const downshiftRpm = idleRpm + (redlineRpm - idleRpm) * downshiftRatio;

          if (this.gearNumber < maxGear && this.rpm >= upshiftRpm && throttle > 0.1) {
            this.gearNumber += 1;
            this.gear = String(this.gearNumber) as GearLabel;
            this.justShifted = true;
            this.shiftTimer = dtCfg.shiftTimeSec;
            this.shiftCooldown = dtCfg.shiftTimeSec + 0.14;
          } else if (this.gearNumber > 1 && this.rpm <= downshiftRpm) {
            this.gearNumber -= 1;
            this.gear = String(this.gearNumber) as GearLabel;
            this.downshiftBlip = true;
            this.shiftTimer = dtCfg.shiftTimeSec * 0.85;
            this.shiftCooldown = dtCfg.shiftTimeSec + 0.16;
          }
        }
      }
    }

    this.rpmNormalized = THREE.MathUtils.clamp(
      (this.rpm - idleRpm) / Math.max(1, redlineRpm - idleRpm),
      0,
      1.06
    );
  }

  private alignQuaternionToRoad(roadNormal: THREE.Vector3): void {
    this.scratchForward.copy(this.forward);
    this.scratchUp.copy(roadNormal).normalize();
    this.scratchRight.crossVectors(this.scratchForward, this.scratchUp).normalize();
    const back = this.scratchForward.negate();
    this.scratchBasis.makeBasis(this.scratchRight, this.scratchUp, back);
    this.scratchTargetQuat.setFromRotationMatrix(this.scratchBasis);
    this.quaternion.slerp(this.scratchTargetQuat, 0.42);
  }
}
