import * as THREE from 'three';
import { CHUNK_LENGTH, HighwaySpline, MAX_CHUNK_INDEX } from './HighwaySpline';
import { Terrain, TerrainSurfaceSample } from './Terrain';

export interface PedestriansOptions {
  scene: THREE.Scene;
  spline: HighwaySpline;
  terrain: Terrain;
}

export interface PedestrianUpdateResult {
  impactIntensity: number;
}

type NpcKind = 'walker' | 'jogger' | 'cyclist';

interface PedestrianRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  torsoGroup: THREE.Group;
  headGroup: THREE.Group;
  hairMesh: THREE.Mesh;
  capGroup: THREE.Group;
  capDomeMesh: THREE.Mesh;
  capBrimMesh: THREE.Mesh;
  glassesMesh: THREE.Mesh;
  neckMesh: THREE.Mesh;
  torsoMesh: THREE.Mesh;
  pelvisMesh: THREE.Mesh;
  headMesh: THREE.Mesh;

  shoulderL: THREE.Group;
  elbowL: THREE.Group;
  upperArmL: THREE.Mesh;
  lowerArmL: THREE.Mesh;

  shoulderR: THREE.Group;
  elbowR: THREE.Group;
  upperArmR: THREE.Mesh;
  lowerArmR: THREE.Mesh;

  hipL: THREE.Group;
  kneeL: THREE.Group;
  upperLegL: THREE.Mesh;
  lowerLegL: THREE.Mesh;
  shoeL: THREE.Mesh;

  hipR: THREE.Group;
  kneeR: THREE.Group;
  upperLegR: THREE.Mesh;
  lowerLegR: THREE.Mesh;
  shoeR: THREE.Mesh;
}

interface CyclistRig {
  root: THREE.Group;
  bikeGroup: THREE.Group;
  frontWheel: THREE.Group;
  rearWheel: THREE.Group;
  frameMeshes: THREE.Mesh[];
  rider: PedestrianRig;
  helmetMesh: THREE.Mesh;
}

interface NpcEntity {
  kind: NpcKind;
  chunkIndex: number;
  s: number;
  dir: 1 | -1;
  baseLateralOffset: number; // Beach: positive distFromCurb (1.2..3.6m); Cyclist: positive road lateral offset (+5.8..+6.6m)
  speed: number;
  phase: number;
  strideFreq: number;
  heightScale: number;
  dodgeOffset: number;
  knockOffset: number;
  knockSide: number;
  knockTimer: number;
  hitCooldown: number;
  wheelAngle: number;
  worldPos: THREE.Vector3;
  pedRig: PedestrianRig | null;
  cycRig: CyclistRig | null;
}

const WHEEL_RADIUS = 0.34;

const SKIN_HEXES = [0xf2c9a5, 0xdca57c, 0xc3865c, 0x8f5d3c, 0x613c26, 0xe8b992];
const SHIRT_HEXES = [0xe86c52, 0x264468, 0x526b4a, 0xebe6db, 0xd19a3a, 0x2b7a78, 0xb83f3f, 0x3f4752];
const PANTS_HEXES = [0xc2ae88, 0x2e4a6b, 0x2a2d34, 0x45494e, 0x1d232b];
const SHOE_HEXES = [0xe6e4de, 0x2b2d30, 0x4b5c74, 0xa84336];
const HAIR_HEXES = [0x1c1714, 0x4a3222, 0x7a5634, 0xb5955a, 0x6e6c69];
const BIKE_FRAME_HEXES = [0xb8352f, 0x235284, 0x2f6d5c, 0x2b2f36, 0xc98b2c, 0xdad8d2];

/**
 * Chunk-streaming coastal NPCs:
 * - Left/Ocean side: animated walkers (1.2-1.6 m/s) and joggers (2.8-3.8 m/s)
 *   walking outside the beach curb/guardrail, grounded via Terrain.sampleBeachAtOffset.
 * - Right/Inland paved shoulder: road cyclists (5.0-7.5 m/s) with spinning wheels
 *   and pedaling legs, grounded via HighwaySpline.sampleAtDistance.
 * Pools rigs across chunks for zero runtime allocations and flat memory footprint.
 */
export class Pedestrians {
  private readonly scene: THREE.Scene;
  private readonly spline: HighwaySpline;
  private readonly terrain: Terrain;

  private readonly chunks = new Map<number, NpcEntity[]>();
  private readonly pedPool: PedestrianRig[] = [];
  private readonly cycPool: CyclistRig[] = [];

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  // Shared geometries
  private readonly headGeo: THREE.BufferGeometry;
  private readonly hairGeo: THREE.BufferGeometry;
  private readonly capDomeGeo: THREE.BufferGeometry;
  private readonly capBrimGeo: THREE.BufferGeometry;
  private readonly glassesGeo: THREE.BufferGeometry;
  private readonly neckGeo: THREE.BufferGeometry;
  private readonly torsoGeo: THREE.BufferGeometry;
  private readonly pelvisGeo: THREE.BufferGeometry;
  private readonly upperArmGeo: THREE.BufferGeometry;
  private readonly lowerArmGeo: THREE.BufferGeometry;
  private readonly upperLegGeo: THREE.BufferGeometry;
  private readonly lowerLegGeo: THREE.BufferGeometry;
  private readonly shoeGeo: THREE.BufferGeometry;

  private readonly tireGeo: THREE.BufferGeometry;
  private readonly rimGeo: THREE.BufferGeometry;
  private readonly hubGeo: THREE.BufferGeometry;
  private readonly spokeGeo: THREE.BufferGeometry;
  private readonly tubeGeo: THREE.BufferGeometry;
  private readonly dropBarGeo: THREE.BufferGeometry;
  private readonly barCrossGeo: THREE.BufferGeometry;
  private readonly saddleGeo: THREE.BufferGeometry;
  private readonly helmetGeo: THREE.BufferGeometry;

  // Shared material pools
  private readonly skinMats: THREE.MeshStandardMaterial[];
  private readonly shirtMats: THREE.MeshStandardMaterial[];
  private readonly pantsMats: THREE.MeshStandardMaterial[];
  private readonly shoeMats: THREE.MeshStandardMaterial[];
  private readonly hairMats: THREE.MeshStandardMaterial[];
  private readonly bikeFrameMats: THREE.MeshStandardMaterial[];
  private readonly rubberMat: THREE.MeshStandardMaterial;
  private readonly metalMat: THREE.MeshStandardMaterial;
  private readonly darkMat: THREE.MeshStandardMaterial;
  private readonly glassesMat: THREE.MeshStandardMaterial;

  // Pre-allocated zero-alloc update scratch state
  private readonly scratchPos = new THREE.Vector3();
  private readonly scratchTan = new THREE.Vector3();
  private readonly scratchRight = new THREE.Vector3();
  private readonly scratchNorm = new THREE.Vector3();
  private readonly scratchForward = new THREE.Vector3();
  private readonly scratchSide = new THREE.Vector3();
  private readonly scratchUp = new THREE.Vector3();
  private readonly scratchBasis = new THREE.Matrix4();
  private readonly scratchQuat = new THREE.Quaternion();
  private readonly scratchRollQuat = new THREE.Quaternion();
  private readonly localForwardAxis = new THREE.Vector3(0, 0, 1);
  private readonly scratchBeachSample: TerrainSurfaceSample = {
    position: new THREE.Vector3(),
    normal: new THREE.Vector3(),
    slope: 0,
  };

  constructor(options: PedestriansOptions) {
    this.scene = options.scene;
    this.spline = options.spline;
    this.terrain = options.terrain;

    // Human rig shared geometries
    this.headGeo = new THREE.SphereGeometry(0.105, 12, 10);
    this.hairGeo = new THREE.SphereGeometry(0.112, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.56);
    this.capDomeGeo = new THREE.SphereGeometry(0.114, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.52);
    this.capBrimGeo = new THREE.CylinderGeometry(0.112, 0.118, 0.018, 10, 1, false, -0.75, 1.5);
    this.capBrimGeo.scale(1.0, 1.0, 1.45);
    this.glassesGeo = new THREE.CylinderGeometry(0.108, 0.108, 0.032, 10, 1, false, -0.52, 1.04);
    this.neckGeo = new THREE.CylinderGeometry(0.042, 0.05, 0.085, 8);
    this.torsoGeo = new THREE.CylinderGeometry(0.165, 0.125, 0.46, 12);
    this.torsoGeo.scale(1.0, 1.0, 0.68);
    this.pelvisGeo = new THREE.SphereGeometry(0.128, 10, 8);
    this.pelvisGeo.scale(1.02, 0.72, 0.76);

    this.upperArmGeo = new THREE.CapsuleGeometry(0.04, 0.21, 4, 8);
    this.upperArmGeo.translate(0, -0.135, 0);
    this.lowerArmGeo = new THREE.CapsuleGeometry(0.033, 0.2, 4, 8);
    this.lowerArmGeo.translate(0, -0.125, 0);

    this.upperLegGeo = new THREE.CapsuleGeometry(0.06, 0.29, 4, 8);
    this.upperLegGeo.translate(0, -0.185, 0);
    this.lowerLegGeo = new THREE.CapsuleGeometry(0.045, 0.3, 4, 8);
    this.lowerLegGeo.translate(0, -0.185, 0);
    this.shoeGeo = new THREE.CapsuleGeometry(0.044, 0.11, 4, 8);
    this.shoeGeo.rotateX(Math.PI / 2);
    this.shoeGeo.scale(0.88, 0.68, 1.0);
    this.shoeGeo.translate(0, -0.015, 0.04);

    // Road bike shared geometries (wheel plane = YZ, spins around local X)
    this.tireGeo = new THREE.TorusGeometry(0.315, 0.025, 8, 22);
    this.tireGeo.rotateY(Math.PI / 2);
    this.rimGeo = new THREE.TorusGeometry(0.288, 0.013, 6, 22);
    this.rimGeo.rotateY(Math.PI / 2);
    this.hubGeo = new THREE.CylinderGeometry(0.028, 0.028, 0.08, 8);
    this.hubGeo.rotateZ(Math.PI / 2);
    this.spokeGeo = new THREE.CylinderGeometry(0.005, 0.005, 0.57, 4);

    this.tubeGeo = new THREE.CylinderGeometry(0.015, 0.015, 1.0, 6);
    this.dropBarGeo = new THREE.TorusGeometry(0.068, 0.012, 6, 10, Math.PI);
    this.dropBarGeo.rotateY(Math.PI / 2);
    this.barCrossGeo = new THREE.CylinderGeometry(0.013, 0.013, 0.4, 6);
    this.barCrossGeo.rotateZ(Math.PI / 2);
    this.saddleGeo = new THREE.CapsuleGeometry(0.036, 0.14, 4, 8);
    this.saddleGeo.rotateX(Math.PI / 2);
    this.saddleGeo.scale(1.15, 0.55, 1.0);
    this.helmetGeo = new THREE.SphereGeometry(0.122, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.56);
    this.helmetGeo.scale(0.95, 0.92, 1.18);

    this.geometries.push(
      this.headGeo,
      this.hairGeo,
      this.capDomeGeo,
      this.capBrimGeo,
      this.glassesGeo,
      this.neckGeo,
      this.torsoGeo,
      this.pelvisGeo,
      this.upperArmGeo,
      this.lowerArmGeo,
      this.upperLegGeo,
      this.lowerLegGeo,
      this.shoeGeo,
      this.tireGeo,
      this.rimGeo,
      this.hubGeo,
      this.spokeGeo,
      this.tubeGeo,
      this.dropBarGeo,
      this.barCrossGeo,
      this.saddleGeo,
      this.helmetGeo
    );

    // Build shared materials
    this.skinMats = SKIN_HEXES.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.72 }));
    this.shirtMats = SHIRT_HEXES.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.82 }));
    this.pantsMats = PANTS_HEXES.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.86 }));
    this.shoeMats = SHOE_HEXES.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.74 }));
    this.hairMats = HAIR_HEXES.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.84 }));
    this.bikeFrameMats = BIKE_FRAME_HEXES.map(
      (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.34, metalness: 0.65 })
    );
    this.rubberMat = new THREE.MeshStandardMaterial({ color: 0x1a1c1e, roughness: 0.88, metalness: 0.05 });
    this.metalMat = new THREE.MeshStandardMaterial({ color: 0xb7bdc4, roughness: 0.28, metalness: 0.85 });
    this.darkMat = new THREE.MeshStandardMaterial({ color: 0x24272b, roughness: 0.65, metalness: 0.35 });
    this.glassesMat = new THREE.MeshStandardMaterial({ color: 0x11151c, roughness: 0.14, metalness: 0.45 });

    this.materials.push(
      ...this.skinMats,
      ...this.shirtMats,
      ...this.pantsMats,
      ...this.shoeMats,
      ...this.hairMats,
      ...this.bikeFrameMats,
      this.rubberMat,
      this.metalMat,
      this.darkMat,
      this.glassesMat
    );

    this.ensureChunksAround(0, 0, 8);
  }

  public ensureChunksAround(centerIndex: number, behind = 3, ahead = 8): void {
    const clampedCenter = THREE.MathUtils.clamp(centerIndex, 0, MAX_CHUNK_INDEX);
    const minBuild = Math.max(0, clampedCenter - behind);
    const maxBuild = Math.min(MAX_CHUNK_INDEX, clampedCenter + ahead);
    const minKeep = Math.max(0, minBuild - 1);
    const maxKeep = Math.min(MAX_CHUNK_INDEX, maxBuild + 1);

    for (let idx = minBuild; idx <= maxBuild; idx++) {
      if (!this.chunks.has(idx)) {
        this.chunks.set(idx, this.buildChunkNpcs(idx));
      }
    }

    for (const [key, list] of this.chunks.entries()) {
      if (key < minKeep || key > maxKeep) {
        this.releaseChunkNpcs(list);
        this.chunks.delete(key);
      }
    }
  }

  private buildChunkNpcs(chunkIndex: number): NpcEntity[] {
    const list: NpcEntity[] = [];
    const splineChunk = this.spline.getChunk(chunkIndex);
    const midSample = splineChunk.samples[Math.floor(splineChunk.samples.length * 0.5)];
    const bw = midSample.biomeWeights;

    // 1. Walkers & Joggers along the Left/Ocean beach side (3-5 per 250m chunk; denser on Beach Coast)
    const beachFactor = bw[0];
    const rockyFactor = bw[2] * 0.5 + bw[3] * 0.5;
    let pedCount = 3 + Math.round(hashIndex(chunkIndex, 13) * 1.4); // 3-4 base
    if (beachFactor > 0.42) pedCount = 4 + Math.round(hashIndex(chunkIndex, 19)); // 4-5 in Beach Coast
    else if (rockyFactor > 0.55) pedCount = 3; // sparser in steep Red Rock / Misty Bluff

    const startS = chunkIndex * CHUNK_LENGTH;
    for (let i = 0; i < pedCount; i++) {
      const h1 = hashIndex(chunkIndex * 71 + i, 29);
      const h2 = hashIndex(chunkIndex * 71 + i, 53);
      const h3 = hashIndex(chunkIndex * 71 + i, 89);
      const h4 = hashIndex(chunkIndex * 71 + i, 131);

      const isJogger = h1 > 0.56;
      const kind: NpcKind = isJogger ? 'jogger' : 'walker';
      const s = startS + 14 + ((i + h2 * 0.72) / pedCount) * (CHUNK_LENGTH - 28);
      const dir: 1 | -1 = h3 < 0.5 ? 1 : -1;
      // 1.2m - 3.6m outward from beach curb (= ~1.4m - 3.8m outside ocean guardrail)
      const distFromCurb = 1.25 + h4 * 2.35;
      const speed = isJogger ? 2.8 + h1 * 1.0 : 1.2 + h2 * 0.4;

      const pedRig = this.acquirePedestrianRig();
      this.applyPedestrianStyle(pedRig, chunkIndex * 31 + i * 7, isJogger);
      pedRig.root.scale.setScalar(1);
      pedRig.root.visible = true;
      this.scene.add(pedRig.root);

      list.push({
        kind,
        chunkIndex,
        s,
        dir,
        baseLateralOffset: distFromCurb,
        speed,
        phase: h4 * Math.PI * 2,
        strideFreq: isJogger ? 3.2 : 2.35,
        heightScale: 0.94 + h3 * 0.13,
        dodgeOffset: 0,
        knockOffset: 0,
        knockSide: -1,
        knockTimer: 0,
        hitCooldown: 0,
        wheelAngle: 0,
        worldPos: new THREE.Vector3(),
        pedRig,
        cycRig: null,
      });
    }

    // 2. Road Cyclists on the Right/Inland paved shoulder (1-2 per 250m chunk)
    const cycCount = hashIndex(chunkIndex, 211) > 0.38 ? 2 : 1;
    for (let i = 0; i < cycCount; i++) {
      const h1 = hashIndex(chunkIndex * 97 + i, 173);
      const h2 = hashIndex(chunkIndex * 97 + i, 227);
      const h3 = hashIndex(chunkIndex * 97 + i, 277);

      const s = startS + 25 + ((i + 0.25 + h1 * 0.5) / cycCount) * (CHUNK_LENGTH - 50);
      const sample = this.spline.sampleAtDistance(s, this.scratchPos, this.scratchTan, this.scratchRight, this.scratchNorm);
      const minShoulder = Math.max(5.7, sample.roadHalfWidth - 0.55);
      const maxShoulder = Math.max(minShoulder + 0.35, Math.min(6.6, sample.roadHalfWidth - 0.05));
      const lateralOffset = THREE.MathUtils.lerp(minShoulder, maxShoulder, h2);
      const dir: 1 | -1 = h3 < 0.7 ? 1 : -1;
      const speed = 5.0 + h1 * 2.5;

      const cycRig = this.acquireCyclistRig();
      this.applyCyclistStyle(cycRig, chunkIndex * 43 + i * 11);
      cycRig.root.visible = true;
      this.scene.add(cycRig.root);

      list.push({
        kind: 'cyclist',
        chunkIndex,
        s,
        dir,
        baseLateralOffset: lateralOffset,
        speed,
        phase: h2 * Math.PI * 2,
        strideFreq: 1.0,
        heightScale: 0.96 + h3 * 0.08,
        dodgeOffset: 0,
        knockOffset: 0,
        knockSide: 1,
        knockTimer: 0,
        hitCooldown: 0,
        wheelAngle: h1 * Math.PI * 2,
        worldPos: new THREE.Vector3(),
        pedRig: null,
        cycRig,
      });
    }

    return list;
  }

  private releaseChunkNpcs(list: NpcEntity[]): void {
    for (const npc of list) {
      if (npc.pedRig) {
        this.scene.remove(npc.pedRig.root);
        npc.pedRig.root.visible = false;
        this.pedPool.push(npc.pedRig);
        npc.pedRig = null;
      }
      if (npc.cycRig) {
        this.scene.remove(npc.cycRig.root);
        npc.cycRig.root.visible = false;
        this.cycPool.push(npc.cycRig);
        npc.cycRig = null;
      }
    }
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    playerSpeed: number
  ): PedestrianUpdateResult {
    let maxImpact = 0;
    const minSOffset = 8;
    const maxSOffset = CHUNK_LENGTH - 8;

    for (const list of this.chunks.values()) {
      for (let i = 0; i < list.length; i++) {
        const npc = list[i];

        if (npc.hitCooldown > 0) npc.hitCooldown = Math.max(0, npc.hitCooldown - dt);
        if (npc.knockTimer > 0) {
          npc.knockTimer = Math.max(0, npc.knockTimer - dt);
        } else {
          npc.knockOffset = THREE.MathUtils.lerp(npc.knockOffset, 0, Math.min(1, 2.2 * dt));
        }

        // Advance NPC along its owning chunk and cleanly reverse at chunk bounds so terrain grounding is always valid
        const moveMul = npc.knockTimer > 1.8 ? 0.12 : 1.0;
        const stepSpeed = npc.speed * moveMul;
        npc.s += npc.dir * stepSpeed * dt;
        const chunkStart = npc.chunkIndex * CHUNK_LENGTH;
        if (npc.s < chunkStart + minSOffset) {
          npc.s = chunkStart + minSOffset;
          npc.dir = 1;
        } else if (npc.s > chunkStart + maxSOffset) {
          npc.s = chunkStart + maxSOffset;
          npc.dir = -1;
        }

        // Distance check against player car from previous frame worldPos
        const dx = npc.worldPos.x - playerPos.x;
        const dz = npc.worldPos.z - playerPos.z;
        const horizDistSq = dx * dx + dz * dz;

        if (horizDistSq < 12.25 && Math.abs(playerSpeed) > 3.5) {
          // Near-miss dodge (dist < 3.5m)
          const targetDodge = npc.kind === 'cyclist' ? 0.85 : 1.05;
          npc.dodgeOffset = THREE.MathUtils.lerp(npc.dodgeOffset, targetDodge, Math.min(1, 9.0 * dt));
        } else {
          npc.dodgeOffset = THREE.MathUtils.lerp(npc.dodgeOffset, 0, Math.min(1, 2.6 * dt));
        }

        if (horizDistSq < 2.4 && npc.hitCooldown <= 0 && Math.abs(playerSpeed) > 1.8) {
          // Direct shoulder impact
          npc.hitCooldown = 3.6;
          npc.knockTimer = 3.0;
          npc.knockOffset = npc.kind === 'cyclist' ? 1.45 : 1.75;
          npc.knockSide = npc.kind === 'cyclist' ? 1 : -1;
          const intensity = THREE.MathUtils.clamp(Math.abs(playerSpeed) / 28, 0.25, 1.0);
          if (intensity > maxImpact) maxImpact = intensity;
        }

        if (npc.kind === 'cyclist') {
          this.updateCyclist(npc, dt, stepSpeed);
        } else {
          this.updatePedestrian(npc, dt, stepSpeed);
        }
      }
    }

    return { impactIntensity: maxImpact };
  }

  private updatePedestrian(npc: NpcEntity, dt: number, stepSpeed: number): void {
    const rig = npc.pedRig;
    if (!rig) return;

    const uRing = THREE.MathUtils.clamp((npc.s - npc.chunkIndex * CHUNK_LENGTH) / CHUNK_LENGTH, 0.001, 0.999);
    const distFromCurb = THREE.MathUtils.clamp(
      npc.baseLateralOffset + npc.dodgeOffset + npc.knockOffset,
      0.7,
      7.2
    );

    const sample = this.spline.sampleAtDistance(
      npc.s,
      this.scratchPos,
      this.scratchTan,
      this.scratchRight,
      this.scratchNorm
    );

    const beachOk = this.terrain.sampleBeachAtOffset(
      npc.chunkIndex,
      uRing,
      distFromCurb,
      this.scratchBeachSample
    );

    if (beachOk) {
      npc.worldPos.copy(this.scratchBeachSample.position);
    } else {
      npc.worldPos
        .copy(sample.position)
        .addScaledVector(sample.right, -(sample.roadHalfWidth + 0.6 + distFromCurb));
    }

    // Orient rig along walking direction (+Z local forward)
    this.scratchForward.copy(this.scratchTan).multiplyScalar(npc.dir).setY(0).normalize();
    this.scratchUp.set(0, 1, 0);
    this.scratchSide.crossVectors(this.scratchUp, this.scratchForward).normalize();
    this.scratchBasis.makeBasis(this.scratchSide, this.scratchUp, this.scratchForward);
    this.scratchQuat.setFromRotationMatrix(this.scratchBasis);

    rig.root.position.copy(npc.worldPos);
    rig.root.quaternion.copy(this.scratchQuat);
    rig.root.scale.setScalar(npc.heightScale);

    // Advance gait phase
    npc.phase += stepSpeed * dt * npc.strideFreq;
    const p = npc.phase;
    const isJog = npc.kind === 'jogger';
    const legAmp = isJog ? 0.72 : 0.48;
    const armAmp = isJog ? 0.68 : 0.36;

    const swing = Math.sin(p);
    const opp = Math.sin(p + Math.PI);

    // Body bob & knock stumble
    const bob = Math.abs(Math.sin(p)) * (isJog ? 0.048 : 0.028);
    rig.bodyGroup.position.y = bob;

    const stumbleAmt = npc.knockTimer > 2.0 ? Math.sin(((3.0 - npc.knockTimer) / 1.0) * Math.PI) * 0.65 : 0;
    rig.bodyGroup.rotation.z = stumbleAmt * npc.knockSide;
    rig.bodyGroup.rotation.x = isJog ? 0.14 : 0.03;

    // Legs (negative rotation.x swings thigh forward toward +Z; positive knee.x bends calf backward)
    rig.hipL.rotation.x = -swing * legAmp;
    rig.hipR.rotation.x = -opp * legAmp;

    const kneeFlexL = isJog ? 0.42 + Math.max(0, -swing) * 0.95 : 0.14 + Math.max(0, -swing) * 0.48;
    const kneeFlexR = isJog ? 0.42 + Math.max(0, -opp) * 0.95 : 0.14 + Math.max(0, -opp) * 0.48;
    rig.kneeL.rotation.x = kneeFlexL;
    rig.kneeR.rotation.x = kneeFlexR;

    // Arms counteract legs
    rig.shoulderL.rotation.x = -opp * armAmp;
    rig.shoulderR.rotation.x = -swing * armAmp;
    rig.elbowL.rotation.x = isJog ? -1.18 : -0.34 - Math.max(0, opp) * 0.25;
    rig.elbowR.rotation.x = isJog ? -1.18 : -0.34 - Math.max(0, swing) * 0.25;

    // Subtle torso twist & head stabilization
    rig.torsoGroup.rotation.y = swing * (isJog ? 0.12 : 0.06);
    rig.headGroup.rotation.y = -swing * 0.04;
  }

  private updateCyclist(npc: NpcEntity, dt: number, stepSpeed: number): void {
    const rig = npc.cycRig;
    if (!rig) return;

    const lateral = npc.baseLateralOffset + npc.dodgeOffset + npc.knockOffset;
    const sample = this.spline.sampleAtDistance(
      npc.s,
      this.scratchPos,
      this.scratchTan,
      this.scratchRight,
      this.scratchNorm
    );

    npc.worldPos.copy(sample.position).addScaledVector(sample.right, lateral);

    this.scratchForward.copy(sample.tangent).multiplyScalar(npc.dir).normalize();
    this.scratchUp.copy(sample.normal).normalize();
    this.scratchSide.crossVectors(this.scratchUp, this.scratchForward).normalize();
    this.scratchBasis.makeBasis(this.scratchSide, this.scratchUp, this.scratchForward);
    this.scratchQuat.setFromRotationMatrix(this.scratchBasis);

    // Subtle lean on curves or wobble on bump
    const curveLean = THREE.MathUtils.clamp(-sample.curvature * npc.dir * 45, -0.18, 0.18);
    const bumpLean = npc.knockTimer > 1.8 ? 0.35 : 0;
    this.scratchRollQuat.setFromAxisAngle(this.localForwardAxis, curveLean + bumpLean);
    this.scratchQuat.multiply(this.scratchRollQuat);

    rig.root.position.copy(npc.worldPos);
    rig.root.quaternion.copy(this.scratchQuat);
    rig.root.scale.setScalar(npc.heightScale);

    // Spin wheels synced strictly to distance/wheelRadius
    const wheelDelta = (stepSpeed * dt) / WHEEL_RADIUS;
    npc.wheelAngle += wheelDelta;
    rig.frontWheel.rotation.x = npc.wheelAngle;
    rig.rearWheel.rotation.x = npc.wheelAngle;

    // Rider pedaling motion synced to wheel rotation
    const crankAngle = npc.wheelAngle * 0.45;
    const r = rig.rider;
    r.hipL.rotation.x = -0.92 + Math.sin(crankAngle) * 0.44;
    r.kneeL.rotation.x = 1.02 - Math.cos(crankAngle) * 0.36;

    const crankR = crankAngle + Math.PI;
    r.hipR.rotation.x = -0.92 + Math.sin(crankR) * 0.44;
    r.kneeR.rotation.x = 1.02 - Math.cos(crankR) * 0.36;
  }

  private acquirePedestrianRig(): PedestrianRig {
    return this.pedPool.pop() ?? this.createPedestrianRig(false);
  }

  private acquireCyclistRig(): CyclistRig {
    return this.cycPool.pop() ?? this.createCyclistRig();
  }

  private applyPedestrianStyle(rig: PedestrianRig, seed: number, isJogger: boolean): void {
    const skinMat = this.skinMats[Math.abs(seed) % this.skinMats.length];
    const shirtMat = this.shirtMats[Math.abs(seed * 3 + 1) % this.shirtMats.length];
    const pantsMat = this.pantsMats[Math.abs(seed * 5 + 2) % this.pantsMats.length];
    const shoeMat = this.shoeMats[Math.abs(seed * 7 + 3) % this.shoeMats.length];
    const hairMat = this.hairMats[Math.abs(seed * 11 + 4) % this.hairMats.length];

    rig.headMesh.material = skinMat;
    rig.neckMesh.material = skinMat;
    rig.lowerArmL.material = skinMat;
    rig.lowerArmR.material = skinMat;
    rig.upperArmL.material = isJogger ? skinMat : shirtMat;
    rig.upperArmR.material = isJogger ? skinMat : shirtMat;
    rig.torsoMesh.material = shirtMat;
    rig.pelvisMesh.material = pantsMat;
    rig.upperLegL.material = pantsMat;
    rig.upperLegR.material = pantsMat;
    rig.lowerLegL.material = skinMat;
    rig.lowerLegR.material = skinMat;
    rig.shoeL.material = shoeMat;
    rig.shoeR.material = shoeMat;
    rig.hairMesh.material = hairMat;

    const wearCap = hashIndex(seed, 19) > 0.62;
    rig.capGroup.visible = wearCap;
    rig.hairMesh.visible = !wearCap;
    if (wearCap) {
      const capMat = this.shirtMats[Math.abs(seed * 13 + 5) % this.shirtMats.length];
      rig.capDomeMesh.material = capMat;
      rig.capBrimMesh.material = capMat;
    }

    rig.glassesMesh.visible = hashIndex(seed, 31) > 0.45;
  }

  private applyCyclistStyle(cyc: CyclistRig, seed: number): void {
    const skinMat = this.skinMats[Math.abs(seed) % this.skinMats.length];
    const jerseyMat = this.shirtMats[Math.abs(seed * 5 + 2) % this.shirtMats.length];
    const shortMat = this.pantsMats[Math.abs(seed * 3 + 4) % this.pantsMats.length];
    const shoeMat = this.shoeMats[Math.abs(seed * 7 + 1) % this.shoeMats.length];
    const frameMat = this.bikeFrameMats[Math.abs(seed * 9 + 3) % this.bikeFrameMats.length];
    const helmetMat = this.shirtMats[Math.abs(seed * 11 + 6) % this.shirtMats.length];

    const r = cyc.rider;
    r.headMesh.material = skinMat;
    r.neckMesh.material = skinMat;
    r.torsoMesh.material = jerseyMat;
    r.upperArmL.material = jerseyMat;
    r.upperArmR.material = jerseyMat;
    r.lowerArmL.material = skinMat;
    r.lowerArmR.material = skinMat;
    r.pelvisMesh.material = shortMat;
    r.upperLegL.material = shortMat;
    r.upperLegR.material = shortMat;
    r.lowerLegL.material = skinMat;
    r.lowerLegR.material = skinMat;
    r.shoeL.material = shoeMat;
    r.shoeR.material = shoeMat;
    r.hairMesh.visible = false;
    r.capGroup.visible = false;
    r.glassesMesh.visible = true;

    cyc.helmetMesh.material = helmetMat;
    for (const m of cyc.frameMeshes) {
      m.material = frameMat;
    }
  }

  private createPedestrianRig(forCyclist: boolean): PedestrianRig {
    const root = new THREE.Group();
    const bodyGroup = new THREE.Group();
    root.add(bodyGroup);

    const skinMat = this.skinMats[0];
    const shirtMat = this.shirtMats[0];
    const pantsMat = this.pantsMats[0];
    const shoeMat = this.shoeMats[0];
    const hairMat = this.hairMats[0];

    const pelvisMesh = new THREE.Mesh(this.pelvisGeo, pantsMat);
    pelvisMesh.position.y = 0.87;
    pelvisMesh.castShadow = true;
    bodyGroup.add(pelvisMesh);

    const torsoGroup = new THREE.Group();
    torsoGroup.position.y = 0.90;
    bodyGroup.add(torsoGroup);

    const torsoMesh = new THREE.Mesh(this.torsoGeo, shirtMat);
    torsoMesh.position.y = 0.24;
    torsoMesh.castShadow = true;
    torsoGroup.add(torsoMesh);

    const headGroup = new THREE.Group();
    headGroup.position.y = 0.48;
    torsoGroup.add(headGroup);

    const neckMesh = new THREE.Mesh(this.neckGeo, skinMat);
    neckMesh.position.y = 0.035;
    headGroup.add(neckMesh);

    const headMesh = new THREE.Mesh(this.headGeo, skinMat);
    headMesh.position.y = 0.145;
    headMesh.castShadow = true;
    headGroup.add(headMesh);

    const hairMesh = new THREE.Mesh(this.hairGeo, hairMat);
    hairMesh.position.y = 0.15;
    hairMesh.rotation.x = -0.15;
    headGroup.add(hairMesh);

    const capGroup = new THREE.Group();
    capGroup.position.y = 0.16;
    const capDomeMesh = new THREE.Mesh(this.capDomeGeo, shirtMat);
    const capBrimMesh = new THREE.Mesh(this.capBrimGeo, shirtMat);
    capBrimMesh.position.set(0, -0.005, 0.055);
    capGroup.add(capDomeMesh, capBrimMesh);
    capGroup.visible = false;
    headGroup.add(capGroup);

    const glassesMesh = new THREE.Mesh(this.glassesGeo, this.glassesMat);
    glassesMesh.position.set(0, 0.155, 0.008);
    headGroup.add(glassesMesh);

    // Arms (attached to torso shoulders)
    const shoulderL = new THREE.Group();
    shoulderL.position.set(0.185, 0.43, 0);
    const upperArmL = new THREE.Mesh(this.upperArmGeo, shirtMat);
    upperArmL.castShadow = true;
    const elbowL = new THREE.Group();
    elbowL.position.set(0, -0.27, 0);
    const lowerArmL = new THREE.Mesh(this.lowerArmGeo, skinMat);
    lowerArmL.castShadow = true;
    elbowL.add(lowerArmL);
    shoulderL.add(upperArmL, elbowL);
    torsoGroup.add(shoulderL);

    const shoulderR = new THREE.Group();
    shoulderR.position.set(-0.185, 0.43, 0);
    const upperArmR = new THREE.Mesh(this.upperArmGeo, shirtMat);
    upperArmR.castShadow = true;
    const elbowR = new THREE.Group();
    elbowR.position.set(0, -0.27, 0);
    const lowerArmR = new THREE.Mesh(this.lowerArmGeo, skinMat);
    lowerArmR.castShadow = true;
    elbowR.add(lowerArmR);
    shoulderR.add(upperArmR, elbowR);
    torsoGroup.add(shoulderR);

    // Legs (attached to hips at y = 0.86)
    const hipL = new THREE.Group();
    hipL.position.set(0.088, 0.86, 0);
    const upperLegL = new THREE.Mesh(this.upperLegGeo, pantsMat);
    upperLegL.castShadow = true;
    const kneeL = new THREE.Group();
    kneeL.position.set(0, -0.41, 0);
    const lowerLegL = new THREE.Mesh(this.lowerLegGeo, skinMat);
    lowerLegL.castShadow = true;
    const shoeL = new THREE.Mesh(this.shoeGeo, shoeMat);
    shoeL.position.set(0, -0.415, 0);
    kneeL.add(lowerLegL, shoeL);
    hipL.add(upperLegL, kneeL);
    bodyGroup.add(hipL);

    const hipR = new THREE.Group();
    hipR.position.set(-0.088, 0.86, 0);
    const upperLegR = new THREE.Mesh(this.upperLegGeo, pantsMat);
    upperLegR.castShadow = true;
    const kneeR = new THREE.Group();
    kneeR.position.set(0, -0.41, 0);
    const lowerLegR = new THREE.Mesh(this.lowerLegGeo, skinMat);
    lowerLegR.castShadow = true;
    const shoeR = new THREE.Mesh(this.shoeGeo, shoeMat);
    shoeR.position.set(0, -0.415, 0);
    kneeR.add(lowerLegR, shoeR);
    hipR.add(upperLegR, kneeR);
    bodyGroup.add(hipR);

    if (forCyclist) {
      // Seat rider pose on road bike
      pelvisMesh.position.y = 0.90;
      hipL.position.set(0.088, 0.89, -0.14);
      hipR.position.set(-0.088, 0.89, -0.14);
      torsoGroup.position.set(0, 0.92, -0.14);
      torsoGroup.rotation.x = 0.56;
      headGroup.rotation.x = -0.34;
      shoulderL.rotation.x = -0.95;
      elbowL.rotation.x = -0.35;
      shoulderR.rotation.x = -0.95;
      elbowR.rotation.x = -0.35;
    }

    return {
      root,
      bodyGroup,
      torsoGroup,
      headGroup,
      hairMesh,
      capGroup,
      capDomeMesh,
      capBrimMesh,
      glassesMesh,
      neckMesh,
      torsoMesh,
      pelvisMesh,
      headMesh,
      shoulderL,
      elbowL,
      upperArmL,
      lowerArmL,
      shoulderR,
      elbowR,
      upperArmR,
      lowerArmR,
      hipL,
      kneeL,
      upperLegL,
      lowerLegL,
      shoeL,
      hipR,
      kneeR,
      upperLegR,
      lowerLegR,
      shoeR,
    };
  }

  private createCyclistRig(): CyclistRig {
    const root = new THREE.Group();
    const bikeGroup = new THREE.Group();
    root.add(bikeGroup);

    const frameMat = this.bikeFrameMats[0];
    const frameMeshes: THREE.Mesh[] = [];

    // Wheel builder helper
    const makeWheel = (zPos: number): THREE.Group => {
      const wg = new THREE.Group();
      wg.position.set(0, WHEEL_RADIUS, zPos);
      const tire = new THREE.Mesh(this.tireGeo, this.rubberMat);
      tire.castShadow = true;
      const rim = new THREE.Mesh(this.rimGeo, this.metalMat);
      const hub = new THREE.Mesh(this.hubGeo, this.metalMat);
      wg.add(tire, rim, hub);

      for (let s = 0; s < 4; s++) {
        const spoke = new THREE.Mesh(this.spokeGeo, this.metalMat);
        spoke.rotation.x = (s / 4) * Math.PI;
        wg.add(spoke);
      }
      return wg;
    };

    const rearWheel = makeWheel(-0.54);
    const frontWheel = makeWheel(0.54);
    bikeGroup.add(rearWheel, frontWheel);

    // Road bike frame tubes connecting exact coordinates in YZ plane
    const addTube = (y0: number, z0: number, y1: number, z1: number, mat: THREE.Material, trackColor: boolean, scaleR = 1.0) => {
      const dy = y1 - y0;
      const dz = z1 - z0;
      const len = Math.hypot(dy, dz);
      const mesh = new THREE.Mesh(this.tubeGeo, mat);
      mesh.position.set(0, (y0 + y1) * 0.5, (z0 + z1) * 0.5);
      mesh.scale.set(scaleR, len, scaleR);
      // Cylinder starts along +Y -> rotate around X to point (0, dy, dz)
      mesh.rotation.x = Math.atan2(dz, dy);
      mesh.castShadow = true;
      bikeGroup.add(mesh);
      if (trackColor) frameMeshes.push(mesh);
    };

    // Crank BB = (0.28, -0.04), Seat cluster = (0.78, -0.20), Head top = (0.80, 0.34), Head bottom = (0.66, 0.39)
    addTube(0.28, -0.04, 0.78, -0.20, frameMat, true, 1.0); // seat tube
    addTube(0.78, -0.20, 0.80, 0.34, frameMat, true, 0.95); // top tube
    addTube(0.28, -0.04, 0.68, 0.38, frameMat, true, 1.15); // down tube
    addTube(0.34, -0.54, 0.28, -0.04, frameMat, true, 0.75); // chain stay
    addTube(0.34, -0.54, 0.76, -0.19, frameMat, true, 0.7); // seat stay
    addTube(0.34, 0.54, 0.82, 0.33, frameMat, true, 0.95); // fork + head tube
    addTube(0.78, -0.20, 0.92, -0.24, this.metalMat, false, 0.8); // seatpost
    addTube(0.82, 0.33, 0.94, 0.40, this.metalMat, false, 0.85); // stem

    const saddle = new THREE.Mesh(this.saddleGeo, this.darkMat);
    saddle.position.set(0, 0.93, -0.24);
    bikeGroup.add(saddle);

    const barCross = new THREE.Mesh(this.barCrossGeo, this.darkMat);
    barCross.position.set(0, 0.94, 0.40);
    bikeGroup.add(barCross);

    const dropL = new THREE.Mesh(this.dropBarGeo, this.darkMat);
    dropL.position.set(0.19, 0.88, 0.43);
    const dropR = new THREE.Mesh(this.dropBarGeo, this.darkMat);
    dropR.position.set(-0.19, 0.88, 0.43);
    bikeGroup.add(dropL, dropR);

    // Rider
    const rider = this.createPedestrianRig(true);
    const helmetMesh = new THREE.Mesh(this.helmetGeo, this.shirtMats[0]);
    helmetMesh.position.y = 0.165;
    helmetMesh.castShadow = true;
    rider.headGroup.add(helmetMesh);
    root.add(rider.root);

    return {
      root,
      bikeGroup,
      frontWheel,
      rearWheel,
      frameMeshes,
      rider,
      helmetMesh,
    };
  }

  public dispose(): void {
    for (const list of this.chunks.values()) {
      for (const npc of list) {
        if (npc.pedRig) this.scene.remove(npc.pedRig.root);
        if (npc.cycRig) this.scene.remove(npc.cycRig.root);
      }
    }
    this.chunks.clear();
    this.pedPool.length = 0;
    this.cycPool.length = 0;

    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
  }
}

function hashIndex(idx: number, salt: number): number {
  const n = Math.sin(idx * 12.9898 + salt * 78.233) * 43758.5453;
  return n - Math.floor(n);
}
