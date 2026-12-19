import * as THREE from 'three';
import { HighwaySpline, ROUTE_LENGTH } from './HighwaySpline';
import { QUALITY } from '../core/quality';
import {
  type CollisionOutcome,
  createTrafficAgent,
  type PlayerTrafficState,
  resolvePlayerTrafficCollisions,
  stepTrafficAgents,
  TRAFFIC_TYPE_SPECS,
  type TrafficAgent,
  type TrafficVehicleType,
} from './TrafficAI';

export interface TrafficOptions {
  scene: THREE.Scene;
  spline: HighwaySpline;
  count?: number;
}

interface TrafficCarVisual {
  agent: TrafficAgent;
  root: THREE.Group;
  brakeLightMat: THREE.MeshStandardMaterial;
  signalLeftMat: THREE.MeshStandardMaterial;
  signalRightMat: THREE.MeshStandardMaterial;
  position: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  normal: THREE.Vector3;
}

const MUTED_TRAFFIC_COLORS = [
  0x8b929a,
  0x2e3b49,
  0xb5a692,
  0xd8d7d2,
  0x4c4642,
  0x5f262a,
  0x3f4c45,
  0x23272e,
];

const MIXED_TYPES: readonly TrafficVehicleType[] = [
  'sedan',
  'coupe',
  'suv',
  'van',
  'sedan',
  'truck',
  'coupe',
  'suv',
];

/**
 * Real-world AI traffic powered by `TrafficAI.ts`:
 * - IDM car-following (brakes & stops for slower traffic AND the player)
 * - Simple lane-change overtaking when opposite lane is clear for 150 m
 * - Two-mass momentum-exchange collisions with restitution ~0.2 and yaw kick
 * - Hard crashes (> 25 km/h rel) leave stopped cars with blinking hazard lights for 20 s
 * - Lean default count (8) with mixed sedan/coupe/SUV/van/truck silhouettes
 */
export class Traffic {
  public readonly group = new THREE.Group();

  private readonly scene: THREE.Scene;
  private readonly spline: HighwaySpline;
  private readonly visuals: TrafficCarVisual[] = [];
  private readonly agents: TrafficAgent[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly headlightMat: THREE.MeshStandardMaterial;
  private nightFactor = 0;
  private blinkClock = 0;

  private readonly basisMat = new THREE.Matrix4();
  private readonly yawQuat = new THREE.Quaternion();
  private readonly upAxis = new THREE.Vector3(0, 1, 0);
  private readonly dirForward = new THREE.Vector3();
  private readonly dirRight = new THREE.Vector3();
  private readonly dirBack = new THREE.Vector3();

  private readonly playerStateScratch: PlayerTrafficState = {
    distance: 0,
    laneOffset: 0,
    speedAlongRoad: 0,
    speedLateral: 0,
    massKg: 1500,
    halfLength: 2.3,
    halfWidth: 0.96,
  };
  private readonly roadPosScratch = new THREE.Vector3();
  private readonly roadTanScratch = new THREE.Vector3();
  private readonly roadRightScratch = new THREE.Vector3();
  private readonly roadNormScratch = new THREE.Vector3();
  private readonly outcomeScratch: CollisionOutcome = {
    hitCount: 0,
    hardCrash: false,
    maxImpact: 0,
    playerDeltaS: 0,
    playerDeltaLat: 0,
    playerPushS: 0,
    playerPushLat: 0,
    playerYawImpulse: 0,
    hitAgentId: -1,
  };

  constructor(options: TrafficOptions) {
    this.scene = options.scene;
    this.spline = options.spline;
    const count = Math.min(options.count ?? QUALITY.maxTraffic, QUALITY.maxTraffic);

    const tireGeo = new THREE.CylinderGeometry(0.33, 0.33, 0.24, 10);
    tireGeo.rotateZ(Math.PI / 2);
    const lightGeo = new THREE.BoxGeometry(0.32, 0.09, 0.06);
    const sigGeo = new THREE.BoxGeometry(0.18, 0.09, 0.06);
    this.geometries.push(tireGeo, lightGeo, sigGeo);

    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x101720,
      roughness: 0.1,
      metalness: 0.25,
    });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.88 });
    this.headlightMat = new THREE.MeshStandardMaterial({
      color: 0xfff5dc,
      emissive: 0xffe5b4,
      emissiveIntensity: 0.8,
    });
    this.materials.push(glassMat, tireMat, this.headlightMat);

    const paintMaterials = MUTED_TRAFFIC_COLORS.map((hex) => {
      const m = new THREE.MeshStandardMaterial({
        color: hex,
        metalness: 0.48,
        roughness: 0.32,
      });
      this.materials.push(m);
      return m;
    });

    for (let i = 0; i < count; i++) {
      const direction: 1 | -1 = i % 2 === 0 ? 1 : -1;
      const vType = MIXED_TYPES[i % MIXED_TYPES.length];
      const spec = TRAFFIC_TYPE_SPECS[vType];
      const distance = 220 + i * 115;
      const desiredSpeed =
        vType === 'truck' || vType === 'van'
          ? 16.5 + (i % 3) * 1.4
          : 19.5 + ((i * 2.7) % 6.0);

      const agent = createTrafficAgent(i, vType, direction, distance, desiredSpeed);
      this.agents.push(agent);

      const root = new THREE.Group();
      const paintMat = paintMaterials[i % paintMaterials.length];

      // Per-type body & cabin proportions
      const lowerH = vType === 'truck' ? 1.55 : vType === 'van' ? 1.38 : vType === 'suv' ? 0.78 : 0.56;
      const bodyGeo = new THREE.BoxGeometry(spec.widthM, lowerH, spec.lengthM);
      this.geometries.push(bodyGeo);
      const body = new THREE.Mesh(bodyGeo, paintMat);
      body.position.y = 0.34 + lowerH * 0.5;
      body.castShadow = false; // Lean shadow budget: only player casts shadows
      body.receiveShadow = true;
      root.add(body);

      const cabinLen = vType === 'truck' ? 1.65 : vType === 'van' ? 2.2 : spec.lengthM * 0.48;
      const cabinH = vType === 'truck' ? 0.72 : vType === 'van' ? 0.58 : 0.44;
      const cabinGeo = new THREE.BoxGeometry(spec.widthM * 0.84, cabinH, cabinLen);
      this.geometries.push(cabinGeo);
      const cabin = new THREE.Mesh(cabinGeo, vType === 'truck' ? paintMat : glassMat);
      cabin.position.set(
        0,
        0.34 + lowerH + cabinH * 0.45,
        vType === 'truck' ? -spec.lengthM * 0.3 : 0.14
      );
      root.add(cabin);

      const wheelX = spec.widthM * 0.47;
      const wheelZ = spec.lengthM * 0.31;
      for (const wx of [-wheelX, wheelX]) {
        for (const wz of [-wheelZ, wheelZ]) {
          const wheel = new THREE.Mesh(tireGeo, tireMat);
          wheel.position.set(wx, 0.33, wz);
          root.add(wheel);
        }
      }

      const brakeLightMat = new THREE.MeshStandardMaterial({
        color: 0x6b1118,
        emissive: 0xff1624,
        emissiveIntensity: 0.35,
      });
      const signalLeftMat = new THREE.MeshStandardMaterial({
        color: 0x5c3a00,
        emissive: 0xffa600,
        emissiveIntensity: 0,
      });
      const signalRightMat = new THREE.MeshStandardMaterial({
        color: 0x5c3a00,
        emissive: 0xffa600,
        emissiveIntensity: 0,
      });
      this.materials.push(brakeLightMat, signalLeftMat, signalRightMat);

      const frontZ = -spec.lengthM * 0.5;
      const rearZ = spec.lengthM * 0.5;
      const lx = spec.widthM * 0.34;
      const ly = 0.62;

      for (const side of [-1, 1]) {
        const hl = new THREE.Mesh(lightGeo, this.headlightMat);
        hl.position.set(side * lx, ly, frontZ);
        root.add(hl);

        const tl = new THREE.Mesh(lightGeo, brakeLightMat);
        tl.position.set(side * lx, ly + 0.04, rearZ);
        root.add(tl);
      }

      const sigL = new THREE.Mesh(sigGeo, signalLeftMat);
      sigL.position.set(-spec.widthM * 0.42, ly + 0.04, rearZ + 0.01);
      root.add(sigL);

      const sigR = new THREE.Mesh(sigGeo, signalRightMat);
      sigR.position.set(spec.widthM * 0.42, ly + 0.04, rearZ + 0.01);
      root.add(sigR);

      this.group.add(root);

      const vis: TrafficCarVisual = {
        agent,
        root,
        brakeLightMat,
        signalLeftMat,
        signalRightMat,
        position: new THREE.Vector3(),
        tangent: new THREE.Vector3(),
        right: new THREE.Vector3(),
        normal: new THREE.Vector3(),
      };
      this.updateCarTransform(vis);
      this.visuals.push(vis);
    }

    this.scene.add(this.group);
  }

  public setNightFactor(factor: number): void {
    this.nightFactor = THREE.MathUtils.clamp(factor, 0, 1);
    this.headlightMat.emissiveIntensity = 0.5 + this.nightFactor * 4.2;
  }

  public setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  public resetAround(playerDistance: number): void {
    for (let i = 0; i < this.visuals.length; i++) {
      const v = this.visuals[i];
      const a = v.agent;
      a.distance = THREE.MathUtils.clamp(playerDistance + 140 + i * 110, 45, ROUTE_LENGTH - 45);
      a.laneOffset = a.homeLaneOffset;
      a.targetLaneOffset = a.homeLaneOffset;
      a.currentSpeed = a.desiredSpeed;
      a.accel = 0;
      a.state = 'cruise';
      a.brakeLight = false;
      a.signalLeft = false;
      a.signalRight = false;
      a.hazardLights = false;
      a.crashedTimer = 0;
      a.bumpBrakeTimer = 0;
      a.yawOffset = 0;
      a.yawVel = 0;
      a.bounceCooldown = 0;
      this.updateCarTransform(v);
    }
  }

  public update(
    dt: number,
    playerDistance: number,
    playerPos?: THREE.Vector3,
    playerVelocity?: THREE.Vector3
  ): boolean {
    this.blinkClock += dt;
    const blinkOn = Math.sin(this.blinkClock * 9.0) > 0;

    let playerState: PlayerTrafficState | null = null;
    if (playerPos && playerVelocity) {
      this.fillPlayerRoadState(playerDistance, playerPos, playerVelocity);
      playerState = this.playerStateScratch;
    }

    stepTrafficAgents(this.agents, dt, playerState, ROUTE_LENGTH, 26.5, undefined, true);

    let anyHonk = false;
    for (let i = 0; i < this.visuals.length; i++) {
      const v = this.visuals[i];
      const a = v.agent;
      if (a.honkTriggered) anyHonk = true;

      // Per-car lights (brake, left/right signal, hazard lights)
      const baseTail = 0.25 + this.nightFactor * 1.4;
      v.brakeLightMat.emissiveIntensity = a.brakeLight ? 3.8 : baseTail;
      const sigL = (a.signalLeft || a.hazardLights) && blinkOn ? 3.5 : 0;
      const sigR = (a.signalRight || a.hazardLights) && blinkOn ? 3.5 : 0;
      v.signalLeftMat.emissiveIntensity = sigL;
      v.signalRightMat.emissiveIntensity = sigR;

      this.updateCarTransform(v);
    }
    return anyHonk;
  }

  public resolvePlayerCollision(
    playerPos: THREE.Vector3,
    playerVelocity: THREE.Vector3,
    outImpulse: THREE.Vector3,
    outContactPos: THREE.Vector3,
    playerDistance = 0
  ): number {
    outImpulse.set(0, 0, 0);
    this.fillPlayerRoadState(playerDistance, playerPos, playerVelocity);

    const outcome = resolvePlayerTrafficCollisions(
      this.agents,
      this.playerStateScratch,
      this.outcomeScratch
    );

    if (outcome.hitCount === 0) return 0;

    // Apply positional separation & real momentum impulse to player in world space
    playerPos.addScaledVector(this.roadTanScratch, outcome.playerPushS);
    playerPos.addScaledVector(this.roadRightScratch, outcome.playerPushLat);
    outImpulse.addScaledVector(this.roadTanScratch, outcome.playerDeltaS);
    outImpulse.addScaledVector(this.roadRightScratch, outcome.playerDeltaLat);

    outContactPos.copy(playerPos);
    outContactPos.y += 0.55;

    return outcome.maxImpact;
  }

  private fillPlayerRoadState(
    playerDistance: number,
    playerPos: THREE.Vector3,
    playerVelocity: THREE.Vector3
  ): void {
    this.spline.sampleAtDistance(
      playerDistance,
      this.roadPosScratch,
      this.roadTanScratch,
      this.roadRightScratch,
      this.roadNormScratch
    );
    const dx = playerPos.x - this.roadPosScratch.x;
    const dz = playerPos.z - this.roadPosScratch.z;
    const latOffset = dx * this.roadRightScratch.x + dz * this.roadRightScratch.z;
    const vAlong =
      playerVelocity.x * this.roadTanScratch.x + playerVelocity.z * this.roadTanScratch.z;
    const vLat =
      playerVelocity.x * this.roadRightScratch.x + playerVelocity.z * this.roadRightScratch.z;

    this.playerStateScratch.distance = playerDistance;
    this.playerStateScratch.laneOffset = latOffset;
    this.playerStateScratch.speedAlongRoad = vAlong;
    this.playerStateScratch.speedLateral = vLat;
  }

  private updateCarTransform(v: TrafficCarVisual): void {
    const a = v.agent;
    this.spline.sampleAtDistance(a.distance, v.position, v.tangent, v.right, v.normal);

    v.position.addScaledVector(v.right, a.laneOffset);
    v.root.position.copy(v.position);

    this.dirForward.copy(v.tangent).multiplyScalar(a.direction);
    this.dirRight.copy(v.right).multiplyScalar(a.direction);
    this.dirBack.copy(this.dirForward).negate();

    this.basisMat.makeBasis(this.dirRight, v.normal, this.dirBack);
    v.root.quaternion.setFromRotationMatrix(this.basisMat);
    if (Math.abs(a.yawOffset) > 0.001) {
      this.yawQuat.setFromAxisAngle(this.upAxis, a.yawOffset);
      v.root.quaternion.multiply(this.yawQuat);
    }
  }

  public dispose(): void {
    this.scene.remove(this.group);
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
  }
}
