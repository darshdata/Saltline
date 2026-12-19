import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { CarMeshMap } from './carConfigs';

export type CarId = 'bmw_m4' | 'amg_gt' | 'porsche_911' | 'audi_r8';

export interface PaintSwatch {
  name: string;
  hex: number;
}

export interface CarSpec {
  id: CarId;
  brand: string;
  name: string;
  subtitle: string;
  defaultColor: number;
  swatches: PaintSwatch[];
  wheelbase: number;
  trackWidth: number;
  wheelRadius: number;
}

interface CarManifest {
  models?: Partial<Record<CarId, string>>;
  meshMaps?: Partial<Record<CarId, CarMeshMap>>;
}

export const CAR_SPECS: Record<CarId, CarSpec> = {
  bmw_m4: {
    id: 'bmw_m4',
    brand: 'BMW',
    name: 'M4 Competition',
    subtitle: '3.0L Twin-Turbo Coupe',
    defaultColor: 0x0d523e,
    swatches: [
      { name: 'Isle of Man Green', hex: 0x0d523e },
      { name: 'Alpine White', hex: 0xe8eae6 },
      { name: 'Portimao Blue', hex: 0x1b4c85 },
      { name: 'Toronto Red', hex: 0xb8252b },
    ],
    wheelbase: 2.82,
    trackWidth: 1.76,
    wheelRadius: 0.34,
  },
  amg_gt: {
    id: 'amg_gt',
    brand: 'Mercedes-AMG',
    name: 'AMG GT',
    subtitle: '4.0L V8 Biturbo',
    defaultColor: 0x626971,
    swatches: [
      { name: 'Selenite Grey', hex: 0x626971 },
      { name: 'Obsidian Black', hex: 0x1e2228 },
      { name: 'Solarbeam Yellow', hex: 0xd99e18 },
      { name: 'Patagonia Red', hex: 0x991f28 },
    ],
    wheelbase: 2.74,
    trackWidth: 1.80,
    wheelRadius: 0.345,
  },
  porsche_911: {
    id: 'porsche_911',
    brand: 'Porsche',
    name: '911 GT3',
    subtitle: '4.0L Flat-6 NA',
    defaultColor: 0xc92226,
    swatches: [
      { name: 'Guards Red', hex: 0xc92226 },
      { name: 'Chalk White', hex: 0xd9d6cd },
      { name: 'Shark Blue', hex: 0x176ea8 },
      { name: 'Racing Yellow', hex: 0xe2b31b },
    ],
    wheelbase: 2.58,
    trackWidth: 1.76,
    wheelRadius: 0.34,
  },
  audi_r8: {
    id: 'audi_r8',
    brand: 'Audi',
    name: 'R8 V10 Performance',
    subtitle: '5.2L V10 Mid-Engine',
    defaultColor: 0x3b6f99,
    swatches: [
      { name: 'Kemora Blue', hex: 0x3b6f99 },
      { name: 'Suzuka Grey', hex: 0xd2d7dc },
      { name: 'Vegas Yellow', hex: 0xdfb21a },
      { name: 'Tango Red', hex: 0xb21e25 },
    ],
    wheelbase: 2.66,
    trackWidth: 1.80,
    wheelRadius: 0.34,
  },
};

export const CAR_ORDER: CarId[] = ['bmw_m4', 'amg_gt', 'porsche_911', 'audi_r8'];

/**
 * World-space tire skid marks & rising drift smoke puffs driven by rear-wheel drift slip.
 * Uses pre-allocated InstancedMesh ring buffers with zero per-frame allocations.
 */
export class DriftVFX {
  private readonly scene: THREE.Scene;

  private readonly skidCount = 360;
  private readonly skidInst: THREE.InstancedMesh;
  private readonly skidGeo: THREE.PlaneGeometry;
  private readonly skidMat: THREE.MeshBasicMaterial;
  private readonly skidAges: Float32Array;
  private readonly skidPos: THREE.Vector3[] = [];
  private readonly skidQuat: THREE.Quaternion[] = [];
  private skidHead = 0;
  private skidDistanceAccum = 0;

  private readonly smokeCount = 150;
  private readonly smokeInst: THREE.InstancedMesh;
  private readonly smokeGeo: THREE.IcosahedronGeometry;
  private readonly smokeMat: THREE.MeshBasicMaterial;
  private readonly smokeAges: Float32Array;
  private readonly smokeMaxAge: Float32Array;
  private readonly smokePos: THREE.Vector3[] = [];
  private readonly smokeVel: THREE.Vector3[] = [];
  private smokeHead = 0;
  private smokeSpawnAccum = 0;

  private readonly sparkCount = 48;
  private readonly sparkInst: THREE.InstancedMesh;
  private readonly sparkGeo: THREE.BoxGeometry;
  private readonly sparkMat: THREE.MeshBasicMaterial;
  private readonly sparkAges: Float32Array;
  private readonly sparkPos: THREE.Vector3[] = [];
  private readonly sparkVel: THREE.Vector3[] = [];
  private sparkHead = 0;

  private readonly scratchMat = new THREE.Matrix4();
  private readonly scratchScale = new THREE.Vector3();
  private readonly scratchQuat = new THREE.Quaternion();
  private readonly scratchColor = new THREE.Color();
  private readonly scratchLeftTire = new THREE.Vector3();
  private readonly scratchRightTire = new THREE.Vector3();
  private readonly scratchPrevPos = new THREE.Vector3();
  private hasPrev = false;

  constructor(scene: THREE.Scene) {
    this.scene = scene;

    this.skidGeo = new THREE.PlaneGeometry(0.28, 1.05);
    this.skidGeo.rotateX(-Math.PI / 2);
    this.skidMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    this.skidInst = new THREE.InstancedMesh(this.skidGeo, this.skidMat, this.skidCount);
    this.skidInst.frustumCulled = false;

    this.skidAges = new Float32Array(this.skidCount);
    this.scratchScale.set(0, 0, 0);
    for (let i = 0; i < this.skidCount; i++) {
      this.skidAges[i] = 999;
      this.skidPos.push(new THREE.Vector3());
      this.skidQuat.push(new THREE.Quaternion());
      this.scratchMat.compose(this.skidPos[i], this.skidQuat[i], this.scratchScale);
      this.skidInst.setMatrixAt(i, this.scratchMat);
      this.skidInst.setColorAt(i, this.scratchColor.setRGB(0.06, 0.06, 0.07));
    }

    this.smokeGeo = new THREE.IcosahedronGeometry(0.42, 1);
    this.smokeMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });
    this.smokeInst = new THREE.InstancedMesh(this.smokeGeo, this.smokeMat, this.smokeCount);
    this.smokeInst.frustumCulled = false;

    this.smokeAges = new Float32Array(this.smokeCount);
    this.smokeMaxAge = new Float32Array(this.smokeCount);
    for (let i = 0; i < this.smokeCount; i++) {
      this.smokeAges[i] = 999;
      this.smokeMaxAge[i] = 1.2;
      this.smokePos.push(new THREE.Vector3());
      this.smokeVel.push(new THREE.Vector3());
      this.scratchMat.compose(this.smokePos[i], this.scratchQuat, this.scratchScale);
      this.smokeInst.setMatrixAt(i, this.scratchMat);
      this.smokeInst.setColorAt(i, this.scratchColor.setRGB(0.92, 0.89, 0.86));
    }

    // 3. Collision & guardrail scrape sparks
    this.sparkGeo = new THREE.BoxGeometry(0.04, 0.04, 0.24);
    this.sparkMat = new THREE.MeshBasicMaterial({
      color: 0xffb347,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sparkInst = new THREE.InstancedMesh(this.sparkGeo, this.sparkMat, this.sparkCount);
    this.sparkInst.frustumCulled = false;
    this.sparkAges = new Float32Array(this.sparkCount);
    for (let i = 0; i < this.sparkCount; i++) {
      this.sparkAges[i] = 999;
      this.sparkPos.push(new THREE.Vector3());
      this.sparkVel.push(new THREE.Vector3());
      this.scratchMat.compose(this.sparkPos[i], this.scratchQuat, this.scratchScale);
      this.sparkInst.setMatrixAt(i, this.scratchMat);
    }

    this.scene.add(this.skidInst, this.smokeInst, this.sparkInst);
  }

  public emitSparks(worldPos: THREE.Vector3, count = 8): void {
    for (let i = 0; i < count; i++) {
      const idx = this.sparkHead;
      this.sparkHead = (this.sparkHead + 1) % this.sparkCount;
      this.sparkAges[idx] = 0;
      this.sparkPos[idx].copy(worldPos);
      this.sparkVel[idx].set(
        (Math.random() - 0.5) * 9,
        2.0 + Math.random() * 4.5,
        (Math.random() - 0.5) * 9
      );
    }
  }

  public update(
    dt: number,
    carPos: THREE.Vector3,
    carQuat: THREE.Quaternion,
    spec: CarSpec,
    driftIntensity: number
  ): void {
    const halfTrack = spec.trackWidth * 0.5;
    const rearOffset = spec.wheelbase * 0.5;

    this.scratchLeftTire.set(-halfTrack, 0.03, rearOffset).applyQuaternion(carQuat).add(carPos);
    this.scratchRightTire.set(halfTrack, 0.03, rearOffset).applyQuaternion(carQuat).add(carPos);

    const movedDist = this.hasPrev ? carPos.distanceTo(this.scratchPrevPos) : 0;
    this.scratchPrevPos.copy(carPos);
    this.hasPrev = true;

    if (driftIntensity > 0.22 && movedDist > 0.02) {
      this.skidDistanceAccum += movedDist;
      if (this.skidDistanceAccum >= 0.72) {
        this.skidDistanceAccum = 0;
        this.spawnSkid(this.scratchLeftTire, carQuat);
        this.spawnSkid(this.scratchRightTire, carQuat);
      }

      this.smokeSpawnAccum += dt * (18 + driftIntensity * 34);
      while (this.smokeSpawnAccum >= 1) {
        this.smokeSpawnAccum -= 1;
        this.spawnSmoke(this.scratchLeftTire, driftIntensity);
        this.spawnSmoke(this.scratchRightTire, driftIntensity);
      }
    } else {
      this.skidDistanceAccum = 0;
      this.smokeSpawnAccum = 0;
    }

    const skidLifetime = 8.0;
    for (let i = 0; i < this.skidCount; i++) {
      if (this.skidAges[i] < skidLifetime) {
        this.skidAges[i] += dt;
        const lifeFrac = 1 - Math.min(1, this.skidAges[i] / skidLifetime);
        this.scratchScale.set(1, 1, lifeFrac > 0.02 ? 1 : 0);
        this.scratchMat.compose(this.skidPos[i], this.skidQuat[i], this.scratchScale);
        this.skidInst.setMatrixAt(i, this.scratchMat);

        const shade = THREE.MathUtils.lerp(0.24, 0.04, lifeFrac);
        this.scratchColor.setRGB(shade, shade, shade + 0.01);
        this.skidInst.setColorAt(i, this.scratchColor);
      }
    }
    this.skidInst.instanceMatrix.needsUpdate = true;
    if (this.skidInst.instanceColor) this.skidInst.instanceColor.needsUpdate = true;

    for (let i = 0; i < this.smokeCount; i++) {
      const maxA = this.smokeMaxAge[i];
      if (this.smokeAges[i] < maxA) {
        this.smokeAges[i] += dt;
        const t = Math.min(1, this.smokeAges[i] / maxA);
        this.smokePos[i].addScaledVector(this.smokeVel[i], dt);
        this.smokeVel[i].multiplyScalar(1 - 1.5 * dt);
        this.smokeVel[i].y += 0.65 * dt;

        const size = t >= 1 ? 0 : (0.55 + t * 2.35) * (1 - t * 0.25);
        this.scratchScale.setScalar(size);
        this.scratchMat.compose(this.smokePos[i], this.scratchQuat, this.scratchScale);
        this.smokeInst.setMatrixAt(i, this.scratchMat);

        const brightness = THREE.MathUtils.lerp(0.95, 0.65, t);
        this.scratchColor.setRGB(brightness, brightness * 0.96, brightness * 0.92);
        this.smokeInst.setColorAt(i, this.scratchColor);
      }
    }
    this.smokeInst.instanceMatrix.needsUpdate = true;
    if (this.smokeInst.instanceColor) this.smokeInst.instanceColor.needsUpdate = true;

    // Update collision sparks
    const sparkLife = 0.42;
    for (let i = 0; i < this.sparkCount; i++) {
      if (this.sparkAges[i] < sparkLife) {
        this.sparkAges[i] += dt;
        const t = Math.min(1, this.sparkAges[i] / sparkLife);
        this.sparkVel[i].y -= 14.0 * dt;
        this.sparkPos[i].addScaledVector(this.sparkVel[i], dt);
        const s = t >= 1 ? 0 : 1 - t;
        this.scratchScale.set(s, s, s * 1.4);
        this.scratchMat.compose(this.sparkPos[i], this.scratchQuat, this.scratchScale);
        this.sparkInst.setMatrixAt(i, this.scratchMat);
      }
    }
    this.sparkInst.instanceMatrix.needsUpdate = true;
  }

  private spawnSkid(worldPos: THREE.Vector3, quat: THREE.Quaternion): void {
    const idx = this.skidHead;
    this.skidHead = (this.skidHead + 1) % this.skidCount;
    this.skidAges[idx] = 0;
    this.skidPos[idx].copy(worldPos);
    this.skidQuat[idx].copy(quat);
  }

  private spawnSmoke(worldPos: THREE.Vector3, intensity: number): void {
    const idx = this.smokeHead;
    this.smokeHead = (this.smokeHead + 1) % this.smokeCount;
    this.smokeAges[idx] = 0;
    this.smokeMaxAge[idx] = 0.85 + Math.random() * 0.55;
    this.smokePos[idx].set(
      worldPos.x + (Math.random() - 0.5) * 0.3,
      worldPos.y + 0.16,
      worldPos.z + (Math.random() - 0.5) * 0.3
    );
    this.smokeVel[idx].set(
      (Math.random() - 0.5) * 1.4,
      0.85 + intensity * 1.2 + Math.random() * 0.6,
      (Math.random() - 0.5) * 1.4
    );
  }

  public dispose(): void {
    this.scene.remove(this.skidInst, this.smokeInst, this.sparkInst);
    this.skidGeo.dispose();
    this.skidMat.dispose();
    this.smokeGeo.dispose();
    this.smokeMat.dispose();
    this.sparkGeo.dispose();
    this.sparkMat.dispose();
  }
}

/**
 * Sports car model controller supporting both:
 * 1. Real external .glb models via GLTFLoader + automatic normalizer
 *    (centers/scales to ~4.6m, tires on y=0, upgrades body paint to clearcoat,
 *    detects front/rear wheel nodes for steering & spinning).
 * 2. Clean procedural fallback coupes when no .glb is registered in manifest.json.
 */
export class VehicleModel {
  public readonly root = new THREE.Group();
  public readonly bodyGroup = new THREE.Group();

  private currentCarId: CarId = 'bmw_m4';
  private paintMat: THREE.MeshPhysicalMaterial;
  private glassMat: THREE.MeshPhysicalMaterial;
  private carbonMat: THREE.MeshStandardMaterial;
  private chromeMat: THREE.MeshStandardMaterial;
  private tireMat: THREE.MeshStandardMaterial;
  private rimMat: THREE.MeshStandardMaterial;
  private caliperMat: THREE.MeshStandardMaterial;
  private discMat: THREE.MeshStandardMaterial;
  private headlightMat: THREE.MeshStandardMaterial;
  private taillightMat: THREE.MeshStandardMaterial;

  private readonly brakeGlowTexture: THREE.CanvasTexture;
  private readonly brakeGlowMat: THREE.MeshBasicMaterial;
  private readonly brakeGlowGeo: THREE.PlaneGeometry;
  private readonly brakeGlowMesh: THREE.Mesh;

  private readonly headlightConeTexture: THREE.CanvasTexture;
  private readonly headlightConeMat: THREE.MeshBasicMaterial;
  private readonly headlightConeGeo: THREE.ConeGeometry;
  private readonly headlightPoolGeo: THREE.PlaneGeometry;
  private readonly headlightPoolMat: THREE.MeshBasicMaterial;
  private readonly headlightBeamSpot: THREE.SpotLight;
  private readonly brakeBounceLight: THREE.PointLight;
  private readonly headlightVfxGroup = new THREE.Group();

  // Contact shadow / AO under chassis
  private readonly contactShadowGeo: THREE.PlaneGeometry;
  private readonly contactShadowTex: THREE.CanvasTexture;
  private readonly contactShadowMat: THREE.MeshBasicMaterial;
  private readonly contactShadowMesh: THREE.Mesh;

  // Real-time 256px CubeCamera for moving reflections of road, sky, and trees on paint/glass/chrome
  private readonly cubeRT: THREE.WebGLCubeRenderTarget;
  private readonly cubeCamera: THREE.CubeCamera;
  private cubeFrameCounter = 0;

  private readonly gltfLoader = new GLTFLoader();
  private readonly dracoLoader = new DRACOLoader();
  private manifestPromise: Promise<CarManifest | null> | null = null;
  private loadSequenceToken = 0;

  private readonly flakeNormalMap: THREE.CanvasTexture;
  private brakeHeat = 0;
  private vibePhase = 0;

  // Built-in working cockpit interior (dashboard, live digital gauges, animated steering wheel)
  private readonly cockpitGroup = new THREE.Group();
  private readonly cockpitSteeringWheel = new THREE.Group();
  private readonly gaugeCanvas: HTMLCanvasElement;
  private readonly gaugeCtx: CanvasRenderingContext2D;
  private readonly gaugeTex: THREE.CanvasTexture;
  private lastGaugeSpeed = -1;
  private lastGaugeGear = '';
  private externalSteeringNode: THREE.Object3D | null = null;

  private frontWheelSteerNodes: THREE.Object3D[] = [];
  private wheelSpinNodes: THREE.Object3D[] = [];
  private wheelBaseOffsetsY: number[] = [];
  private externalModelRoot: THREE.Object3D | null = null;

  private disposableGeos: THREE.BufferGeometry[] = [];
  private extraMaterials: THREE.Material[] = [];

  private headlightsOn = true;
  private nightBeamFactor = 0.12; // updated by Time of Day mood

  constructor(initialCar: CarId = 'bmw_m4') {
    this.root.add(this.bodyGroup);

    // Wire DRACO + Meshopt decoders onto GLTFLoader
    this.dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
    this.gltfLoader.setDRACOLoader(this.dracoLoader);
    this.gltfLoader.setMeshoptDecoder(MeshoptDecoder);

    this.flakeNormalMap = createMetallicFlakeNormalMap();
    this.paintMat = new THREE.MeshPhysicalMaterial({
      color: CAR_SPECS[initialCar].defaultColor,
      metalness: 0.62,
      roughness: 0.18,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      normalMap: this.flakeNormalMap,
      normalScale: new THREE.Vector2(0.06, 0.06),
      envMapIntensity: 1.55,
    });

    this.glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x101822,
      metalness: 0.08,
      roughness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      envMapIntensity: 1.65,
    });

    this.carbonMat = new THREE.MeshStandardMaterial({
      color: 0x1a1e24,
      roughness: 0.45,
      metalness: 0.32,
    });

    this.chromeMat = new THREE.MeshStandardMaterial({
      color: 0xd0d6dc,
      roughness: 0.18,
      metalness: 0.92,
    });

    this.tireMat = new THREE.MeshStandardMaterial({
      color: 0x17191d,
      roughness: 0.82,
      metalness: 0.04,
    });

    this.rimMat = new THREE.MeshStandardMaterial({
      color: 0xc2c8ce,
      roughness: 0.24,
      metalness: 0.88,
    });

    this.caliperMat = new THREE.MeshStandardMaterial({
      color: 0xd91b23,
      roughness: 0.28,
      metalness: 0.35,
    });

    this.discMat = new THREE.MeshStandardMaterial({
      color: 0x767d85,
      emissive: 0xff3b08,
      emissiveIntensity: 0.0,
      roughness: 0.35,
      metalness: 0.8,
    });

    // Build working cockpit interior (dash, live gauge canvas, animated steering wheel)
    this.gaugeCanvas = document.createElement('canvas');
    this.gaugeCanvas.width = 256;
    this.gaugeCanvas.height = 128;
    this.gaugeCtx = this.gaugeCanvas.getContext('2d')!;
    this.gaugeTex = new THREE.CanvasTexture(this.gaugeCanvas);
    this.gaugeTex.colorSpace = THREE.SRGBColorSpace;
    this.buildCockpitInterior();
    this.cockpitGroup.visible = false;
    this.bodyGroup.add(this.cockpitGroup);

    this.headlightMat = new THREE.MeshStandardMaterial({
      color: 0xfff8ea,
      emissive: 0xffe8be,
      emissiveIntensity: 2.5,
      roughness: 0.12,
    });

    this.taillightMat = new THREE.MeshStandardMaterial({
      color: 0xff2233,
      emissive: 0xff1626,
      emissiveIntensity: 2.2,
      roughness: 0.18,
    });

    // Red taillight asphalt reflection pool
    this.brakeGlowTexture = createRadialGlowTexture('rgba(255, 45, 55, 0.95)', 'rgba(220, 20, 35, 0.42)');
    this.brakeGlowGeo = new THREE.PlaneGeometry(3.3, 2.8);
    this.brakeGlowGeo.rotateX(-Math.PI / 2);
    this.brakeGlowMat = new THREE.MeshBasicMaterial({
      map: this.brakeGlowTexture,
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    this.brakeGlowMesh = new THREE.Mesh(this.brakeGlowGeo, this.brakeGlowMat);
    this.brakeGlowMesh.position.set(0, 0.04, 2.75);
    this.root.add(this.brakeGlowMesh);

    // Volumetric headlight cones + ground projection pools (vivid at Dusk/Night)
    this.headlightConeTexture = createBeamConeTexture();
    this.headlightConeGeo = new THREE.ConeGeometry(2.3, 16, 18, 1, true);
    this.headlightConeGeo.translate(0, -8, 0);
    this.headlightConeGeo.rotateX(-Math.PI / 2);

    this.headlightConeMat = new THREE.MeshBasicMaterial({
      map: this.headlightConeTexture,
      color: 0xfff0d2,
      transparent: true,
      opacity: 0.04,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.headlightPoolGeo = new THREE.PlaneGeometry(6.8, 18);
    this.headlightPoolGeo.rotateX(-Math.PI / 2);
    this.headlightPoolMat = new THREE.MeshBasicMaterial({
      map: createRadialGlowTexture('rgba(255, 240, 205, 0.9)', 'rgba(255, 224, 170, 0.32)'),
      transparent: true,
      opacity: 0.04,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });

    const leftCone = new THREE.Mesh(this.headlightConeGeo, this.headlightConeMat);
    leftCone.position.set(-0.66, 0.58, -2.25);
    leftCone.rotation.x = 0.05;
    leftCone.rotation.y = 0.03;

    const rightCone = new THREE.Mesh(this.headlightConeGeo, this.headlightConeMat);
    rightCone.position.set(0.66, 0.58, -2.25);
    rightCone.rotation.x = 0.05;
    rightCone.rotation.y = -0.03;

    const poolMesh = new THREE.Mesh(this.headlightPoolGeo, this.headlightPoolMat);
    poolMesh.position.set(0, 0.045, -11.5);

    // Non-shadow-casting SpotLight casting real illumination onto asphalt & guardrails
    this.headlightBeamSpot = new THREE.SpotLight(0xffe9c2, 2.0, 68, Math.PI * 0.24, 0.65, 1.35);
    this.headlightBeamSpot.castShadow = false;
    this.headlightBeamSpot.position.set(0, 0.64, -2.2);
    this.headlightBeamSpot.target.position.set(0, 0.0, -24);

    // Non-shadow-casting crimson PointLight casting brake reflection onto asphalt behind car
    this.brakeBounceLight = new THREE.PointLight(0xff1a28, 0.35, 8.5, 2.0);
    this.brakeBounceLight.castShadow = false;
    this.brakeBounceLight.position.set(0, 0.56, 2.55);
    this.root.add(this.brakeBounceLight);

    this.headlightVfxGroup.add(
      leftCone,
      rightCone,
      poolMesh,
      this.headlightBeamSpot,
      this.headlightBeamSpot.target
    );
    this.bodyGroup.add(this.headlightVfxGroup);

    // Soft ambient-occlusion contact shadow grounded directly under the car
    this.contactShadowTex = createRadialGlowTexture('rgba(0, 0, 0, 0.68)', 'rgba(0, 0, 0, 0.28)');
    this.contactShadowGeo = new THREE.PlaneGeometry(2.35, 5.1);
    this.contactShadowGeo.rotateX(-Math.PI / 2);
    this.contactShadowMat = new THREE.MeshBasicMaterial({
      map: this.contactShadowTex,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.contactShadowMesh = new THREE.Mesh(this.contactShadowGeo, this.contactShadowMat);
    this.contactShadowMesh.position.set(0, 0.032, 0);
    this.root.add(this.contactShadowMesh);

    // Real-time 256px CubeCamera for live paint/glass/chrome reflections
    this.cubeRT = new THREE.WebGLCubeRenderTarget(256, {
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      type: THREE.HalfFloatType,
    });
    this.cubeCamera = new THREE.CubeCamera(0.6, 2600, this.cubeRT);
    this.cubeCamera.position.set(0, 1.05, 0);
    this.root.add(this.cubeCamera);

    this.setCar(initialCar);
  }

  /**
   * Updates the 256px live CubeCamera reflection every 4 frames (zero allocations)
   * and applies it to paint, glass, and chrome while hiding the car itself.
   */
  public updateLiveReflections(webgl: THREE.WebGLRenderer, scene: THREE.Scene): void {
    this.cubeFrameCounter = (this.cubeFrameCounter + 1) % 4;
    if (this.cubeFrameCounter !== 0) return;

    this.bodyGroup.visible = false;
    this.contactShadowMesh.visible = false;
    this.cubeCamera.update(webgl, scene);
    this.bodyGroup.visible = true;
    this.contactShadowMesh.visible = true;

    this.paintMat.envMap = this.cubeRT.texture;
    this.glassMat.envMap = this.cubeRT.texture;
    this.chromeMat.envMap = this.cubeRT.texture;
  }

  public getCurrentCarId(): CarId {
    return this.currentCarId;
  }

  public getCurrentSpec(): CarSpec {
    return CAR_SPECS[this.currentCarId];
  }

  public setPaintColor(hex: number): void {
    this.paintMat.color.setHex(hex);
  }

  public getPaintColor(): number {
    return this.paintMat.color.getHex();
  }

  public setHeadlights(enabled: boolean): void {
    this.headlightsOn = enabled;
    this.headlightMat.emissiveIntensity = enabled ? (this.nightBeamFactor > 0.5 ? 4.2 : 2.5) : 0.06;
    this.refreshHeadlightVfx();
  }

  public areHeadlightsOn(): boolean {
    return this.headlightsOn;
  }

  /**
   * Scales volumetric headlight beam strength according to Time of Day mood.
   */
  public setNightBeamFactor(factor: number): void {
    this.nightBeamFactor = THREE.MathUtils.clamp(factor, 0, 1);
    if (this.headlightsOn) {
      this.headlightMat.emissiveIntensity = this.nightBeamFactor > 0.5 ? 4.4 : 2.5;
    }
    this.refreshHeadlightVfx();
  }

  public setBraking(braking: boolean): void {
    this.taillightMat.emissiveIntensity = braking ? 7.5 : 2.1;
    const nightBoost = this.nightBeamFactor * 0.22;
    this.brakeGlowMat.opacity = (braking ? 0.52 : 0.16) + nightBoost;
    this.brakeBounceLight.intensity = (braking ? 3.8 : 0.45) * (0.65 + this.nightBeamFactor * 0.85);
  }

  public setCockpitVisible(visible: boolean): void {
    this.cockpitGroup.visible = visible;
  }

  public updateCockpitAndHeat(
    speedKmh: number,
    gear: string,
    rpmNorm: number,
    braking: boolean,
    dt: number
  ): void {
    // Glowing hot brake discs under hard braking at speed
    const absKmh = Math.abs(speedKmh);
    if (braking && absKmh > 25) {
      this.brakeHeat = Math.min(1, this.brakeHeat + dt * 0.95 * Math.min(1, absKmh / 110));
    } else {
      this.brakeHeat = Math.max(0, this.brakeHeat - dt * 0.28);
    }
    this.discMat.emissiveIntensity = this.brakeHeat * this.brakeHeat * 4.5;

    // Subtle idle chassis vibration on bodyGroup
    this.vibePhase += dt * (28 + rpmNorm * 32);
    const vibeAmp = absKmh < 12 ? 0.0022 : 0.0006;
    this.bodyGroup.position.y = Math.sin(this.vibePhase) * vibeAmp;

    // Refresh cockpit digital gauge canvas only when visible and readout changed
    if (!this.cockpitGroup.visible) return;
    const roundedKmh = Math.round(absKmh);
    if (roundedKmh === this.lastGaugeSpeed && gear === this.lastGaugeGear) return;
    this.lastGaugeSpeed = roundedKmh;
    this.lastGaugeGear = gear;

    const ctx = this.gaugeCtx;
    ctx.fillStyle = '#090d14';
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = 'rgba(255, 203, 140, 0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(4, 4, 248, 120);

    // RPM arc / bar
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(16, 18, 224, 12);
    ctx.fillStyle = rpmNorm > 0.85 ? '#ff2c3b' : '#ffbe6b';
    ctx.fillRect(16, 18, Math.max(6, Math.round(rpmNorm * 224)), 12);

    // Speed readout
    ctx.fillStyle = '#f5f7fa';
    ctx.font = 'bold 54px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(roundedKmh), 18, 76);

    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.fillText('KM/H', 20, 108);

    // Gear badge
    ctx.fillStyle = '#ffcb8c';
    ctx.font = 'bold 48px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(gear, 236, 80);

    this.gaugeTex.needsUpdate = true;
  }

  public updateWheelAndBodyPose(
    steeringAngle: number,
    wheelSpinAngle: number,
    pitch: number,
    roll: number,
    wheelBumpOffsets?: [number, number, number, number]
  ): void {
    for (let i = 0; i < this.frontWheelSteerNodes.length; i++) {
      this.frontWheelSteerNodes[i].rotation.y = steeringAngle;
    }
    this.cockpitSteeringWheel.rotation.z = steeringAngle * 3.4;
    if (this.externalSteeringNode) {
      this.externalSteeringNode.rotation.z = steeringAngle * 3.4;
    }
    for (let i = 0; i < this.wheelSpinNodes.length; i++) {
      const node = this.wheelSpinNodes[i];
      node.rotation.x = wheelSpinAngle;
      if (wheelBumpOffsets && i < 4 && this.wheelBaseOffsetsY[i] !== undefined) {
        node.position.y = this.wheelBaseOffsetsY[i] + wheelBumpOffsets[i];
      }
    }
    this.bodyGroup.rotation.x = pitch;
    this.bodyGroup.rotation.z = roll;
  }

  private buildCockpitInterior(): void {
    const dashMat = new THREE.MeshStandardMaterial({ color: 0x16191f, roughness: 0.88, metalness: 0.1 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x2c323b, roughness: 0.45, metalness: 0.6 });
    const gaugeMat = new THREE.MeshBasicMaterial({ map: this.gaugeTex });

    const dashGeo = new THREE.BoxGeometry(1.38, 0.24, 0.42);
    const dash = new THREE.Mesh(dashGeo, dashMat);
    dash.position.set(0, 0.84, -0.52);

    const screenGeo = new THREE.PlaneGeometry(0.32, 0.15);
    const screen = new THREE.Mesh(screenGeo, gaugeMat);
    screen.position.set(-0.36, 0.90, -0.305);
    screen.rotation.x = -0.18;

    const rimGeo = new THREE.TorusGeometry(0.165, 0.018, 10, 24);
    const hubGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.04, 10);
    hubGeo.rotateX(Math.PI / 2);
    const spokeGeo = new THREE.BoxGeometry(0.31, 0.024, 0.02);

    this.cockpitSteeringWheel.position.set(-0.36, 0.86, -0.24);
    this.cockpitSteeringWheel.rotation.x = -0.22;
    this.cockpitSteeringWheel.add(
      new THREE.Mesh(rimGeo, dashMat),
      new THREE.Mesh(hubGeo, trimMat),
      new THREE.Mesh(spokeGeo, trimMat)
    );

    const consoleGeo = new THREE.BoxGeometry(0.26, 0.22, 0.85);
    const consoleMesh = new THREE.Mesh(consoleGeo, dashMat);
    consoleMesh.position.set(0, 0.64, -0.18);

    this.cockpitGroup.add(dash, screen, this.cockpitSteeringWheel, consoleMesh);
    this.disposableGeos.push(); // cockpit lives for VehicleModel lifetime
  }

  public setCar(carId: CarId, customColorHex?: number): void {
    this.currentCarId = carId;
    const token = ++this.loadSequenceToken;
    this.clearCurrentModel();

    const spec = CAR_SPECS[carId];
    this.paintMat.color.setHex(customColorHex ?? spec.defaultColor);

    // Build instant procedural coupe right away, then swap if a real .glb is registered
    this.buildProceduralCar(carId, spec);
    void this.tryLoadRegisteredGLB(carId, token);
  }

  /**
   * Loads and normalizes a .glb car model from a URL onto the vehicle rig.
   * Scales to ~4.6m chassis length, seats tires flush on y=0, upgrades body paint
   * to clearcoat MeshPhysicalMaterial, and wires detected wheels for spin/steer.
   */
  public async loadExternalGLB(url: string, expectedToken?: number): Promise<void> {
    const gltf = await this.gltfLoader.loadAsync(url);
    if (expectedToken !== undefined && expectedToken !== this.loadSequenceToken) {
      disposeObjectTree(gltf.scene);
      return;
    }

    this.clearCurrentModel();
    const model = gltf.scene;
    this.normalizeAndBindGLB(model);
    this.externalModelRoot = model;
    this.bodyGroup.add(model);
  }

  private async tryLoadRegisteredGLB(carId: CarId, token: number): Promise<void> {
    try {
      const manifest = await this.getManifest();
      if (!manifest || token !== this.loadSequenceToken) return;
      const filename = manifest.models?.[carId];
      if (!filename) return;
      const url = filename.startsWith('/') ? filename : `/assets/cars/${filename}`;
      await this.loadExternalGLB(url, token);
    } catch (err) {
      console.warn(
        `[SALTLINE] Failed to load GLB for "${carId}". Falling back to procedural coupe.`,
        err
      );
    }
  }

  private getManifest(): Promise<CarManifest | null> {
    if (!this.manifestPromise) {
      this.manifestPromise = fetch('/assets/cars/manifest.json')
        .then((res) => (res.ok ? (res.json() as Promise<CarManifest>) : null))
        .catch(() => null);
    }
    return this.manifestPromise;
  }

  private normalizeAndBindGLB(model: THREE.Group): void {
    model.updateMatrixWorld(true);
    const rawBox = new THREE.Box3().setFromObject(model);
    const rawSize = new THREE.Vector3();
    rawBox.getSize(rawSize);

    // If model faces +X/-X (wider in X than Z), rotate 90deg so length lies on Z
    if (rawSize.x > rawSize.z * 1.15) {
      model.rotation.y = Math.PI / 2;
      model.updateMatrixWorld(true);
      rawBox.setFromObject(model);
      rawBox.getSize(rawSize);
    }

    const longestHoriz = Math.max(rawSize.z, rawSize.x, 0.01);
    const targetLength = 4.6;
    const scale = targetLength / longestHoriz;
    model.scale.setScalar(scale);
    model.updateMatrixWorld(true);

    const scaledBox = new THREE.Box3().setFromObject(model);
    const center = new THREE.Vector3();
    scaledBox.getCenter(center);

    // Center X/Z at 0 and sit tires flush on y = 0
    model.position.x -= center.x;
    model.position.z -= center.z;
    model.position.y -= scaledBox.min.y;
    model.updateMatrixWorld(true);

    // Upgrade body paint materials to clearcoat and detect wheel nodes
    const detectedWheels: THREE.Object3D[] = [];
    const wheelRegex = /(wheel|rim|tire|tyre)/i;
    const glassRegex = /(glass|window|windshield|windscreen)/i;
    const darkTrimRegex = /(trim|carbon|plastic|rubber|grille|exhaust|interior|seat|chassis|under|brake|caliper)/i;
    const lightRegex = /(light|lamp|headlight|taillight|brake_light|drl|emissive)/i;

    const allMeshes: string[] = [];
    model.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) allMeshes.push(obj.name || '(unnamed)');
      if (wheelRegex.test(obj.name) && obj !== model) {
        // Avoid adding child sub-meshes if an ancestor wheel node was already captured
        let ancestorCaptured = false;
        let p = obj.parent;
        while (p && p !== model) {
          if (detectedWheels.includes(p)) {
            ancestorCaptured = true;
            break;
          }
          p = p.parent;
        }
        if (!ancestorCaptured) {
          detectedWheels.push(obj);
        }
      }

      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;

        const mat = mesh.material;
        const mats = Array.isArray(mat) ? mat : [mat];
        const upgradedMats = mats.map((m) => {
          if (!m) return m;
          const mName = `${mesh.name} ${m.name}`;
          if (
            wheelRegex.test(mName) ||
            glassRegex.test(mName) ||
            darkTrimRegex.test(mName) ||
            lightRegex.test(mName)
          ) {
            if (glassRegex.test(mName)) return this.glassMat;
            return m;
          }

          if (m instanceof THREE.MeshStandardMaterial) {
            if (m.transparent && m.opacity < 0.92) return m;
            // Detect likely body paint material (non-metallic-black, visible painted surface)
            const lum = m.color.r * 0.299 + m.color.g * 0.587 + m.color.b * 0.114;
            if (lum > 0.08 && !m.map) {
              return this.paintMat;
            }
            const clearcoatClone = new THREE.MeshPhysicalMaterial({
              color: m.color,
              map: m.map,
              normalMap: m.normalMap,
              roughnessMap: m.roughnessMap,
              metalness: Math.max(m.metalness, 0.45),
              roughness: Math.min(m.roughness, 0.28),
              clearcoat: 1.0,
              clearcoatRoughness: 0.06,
              envMapIntensity: 1.4,
            });
            this.extraMaterials.push(clearcoatClone);
            return clearcoatClone;
          }
          return m;
        });

        mesh.material = Array.isArray(mat) ? upgradedMats : upgradedMats[0];
      }
    });

    // Wire detected wheels into steering knuckles & spin array
    const frontRegex = /(front|fl|fr|_f\b|f_)/i;
    const rearRegex = /(rear|rl|rr|_r\b|r_|back)/i;
    const wheelBox = new THREE.Box3();
    const wheelCenter = new THREE.Vector3();

    for (const obj of detectedWheels) {
      if (!this.externalSteeringNode && /(steering|steer_wheel)/i.test(obj.name)) {
        this.externalSteeringNode = obj;
      }
    }
    model.traverse((obj) => {
      if (!this.externalSteeringNode && /(steering|steer_wheel)/i.test(obj.name)) {
        this.externalSteeringNode = obj;
      }
    });

    for (const wheelObj of detectedWheels) {
      wheelBox.setFromObject(wheelObj);
      wheelBox.getCenter(wheelCenter);

      const isFront =
        frontRegex.test(wheelObj.name) ||
        (!rearRegex.test(wheelObj.name) && wheelCenter.z < 0);

      if (isFront && wheelObj.parent) {
        const steerPivot = new THREE.Group();
        steerPivot.position.copy(wheelObj.position);
        const parent = wheelObj.parent;
        parent.add(steerPivot);
        wheelObj.position.set(0, 0, 0);
        steerPivot.add(wheelObj);
        this.frontWheelSteerNodes.push(steerPivot);
      }
      this.wheelBaseOffsetsY.push(wheelObj.position.y);
      this.wheelSpinNodes.push(wheelObj);
    }

    console.info(`[SALTLINE] GLB "${this.currentCarId}" loaded:`, {
      totalMeshes: allMeshes.length,
      wheelsMapped: detectedWheels.map((w) => w.name),
      steeringNode: this.externalSteeringNode?.name ?? null,
      sampleMeshes: allMeshes.slice(0, 24),
    });
  }

  private buildProceduralCar(carId: CarId, spec: CarSpec): void {
    if (carId === 'bmw_m4') {
      this.buildBMWM4(spec);
    } else if (carId === 'amg_gt') {
      this.buildAMGGT(spec);
    } else if (carId === 'porsche_911') {
      this.buildPorsche911(spec);
    } else {
      this.buildAudiR8(spec);
    }
    this.buildAllWheels(spec);
  }

  private refreshHeadlightVfx(): void {
    this.headlightVfxGroup.visible = this.headlightsOn;
    if (this.headlightsOn) {
      this.headlightConeMat.opacity = 0.03 + this.nightBeamFactor * 0.22;
      this.headlightPoolMat.opacity = 0.03 + this.nightBeamFactor * 0.42;
      this.headlightBeamSpot.intensity = 1.0 + this.nightBeamFactor * 36.0;
    } else {
      this.headlightBeamSpot.intensity = 0;
    }
  }

  private clearCurrentModel(): void {
    if (this.externalModelRoot) {
      disposeObjectTree(this.externalModelRoot);
      this.externalModelRoot = null;
    }
    for (let i = this.bodyGroup.children.length - 1; i >= 0; i--) {
      const child = this.bodyGroup.children[i];
      if (child !== this.headlightVfxGroup && child !== this.cockpitGroup) {
        this.bodyGroup.remove(child);
      }
    }
    for (let i = this.root.children.length - 1; i >= 0; i--) {
      const child = this.root.children[i];
      if (
        child !== this.bodyGroup &&
        child !== this.brakeGlowMesh &&
        child !== this.brakeBounceLight &&
        child !== this.contactShadowMesh &&
        child !== this.cubeCamera
      ) {
        this.root.remove(child);
      }
    }
    this.frontWheelSteerNodes = [];
    this.wheelSpinNodes = [];
    this.wheelBaseOffsetsY = [];
    this.externalSteeringNode = null;
    for (const g of this.disposableGeos) g.dispose();
    this.disposableGeos = [];
    for (const m of this.extraMaterials) m.dispose();
    this.extraMaterials = [];
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.disposableGeos.push(geo);
    return geo;
  }

  private addMesh(
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    x = 0,
    y = 0,
    z = 0,
    rx = 0,
    ry = 0,
    rz = 0,
    castShadow = true
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(this.trackGeo(geo), mat);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  private addSharedLowerAeroAndExhaust(
    width: number,
    length: number,
    exhaustMode: 'quadOuter' | 'twinCenter' | 'quadOval'
  ): void {
    this.addMesh(
      this.bodyGroup,
      new THREE.BoxGeometry(width + 0.04, 0.06, length + 0.12),
      this.carbonMat,
      0,
      0.2,
      0
    );

    this.addMesh(
      this.bodyGroup,
      new THREE.BoxGeometry(width - 0.18, 0.16, 0.34),
      this.carbonMat,
      0,
      0.27,
      length * 0.5 - 0.08,
      -0.18,
      0,
      0
    );

    for (const fx of [-0.36, -0.12, 0.12, 0.36]) {
      this.addMesh(
        this.bodyGroup,
        new THREE.BoxGeometry(0.03, 0.13, 0.28),
        this.carbonMat,
        fx,
        0.24,
        length * 0.5 + 0.02,
        0,
        0,
        0,
        false
      );
    }

    const tipGeo = new THREE.CylinderGeometry(0.052, 0.052, 0.16, 12);
    tipGeo.rotateX(Math.PI / 2);
    this.trackGeo(tipGeo);

    const tipPositions: number[] =
      exhaustMode === 'twinCenter'
        ? [-0.11, 0.11]
        : exhaustMode === 'quadOuter'
        ? [-0.66, -0.52, 0.52, 0.66]
        : [-0.62, 0.62];

    for (const tx of tipPositions) {
      const tip = new THREE.Mesh(tipGeo, this.chromeMat);
      tip.scale.set(exhaustMode === 'quadOval' ? 1.45 : 1.0, 0.88, 1.0);
      tip.position.set(tx, 0.25, length * 0.5 + 0.05);
      this.bodyGroup.add(tip);
    }

    for (const side of [-1, 1]) {
      this.addMesh(
        this.bodyGroup,
        new THREE.BoxGeometry(0.18, 0.08, 0.14),
        this.carbonMat,
        side * (width * 0.5 + 0.04),
        0.84,
        -0.46,
        0,
        side * -0.18,
        side * 0.08
      );
    }
  }

  private buildBMWM4(spec: CarSpec): void {
    const W = 1.92;
    const L = 4.66;

    // Sculpted beveled side-profile hull (no boxy planks)
    const hullGeo = createSculptedBodyGeometry(W, L, {
      noseY: 0.45,
      hoodY: 0.77,
      beltY: 0.83,
      rearHaunchY: 0.87,
      tailY: 0.81,
      haunchFlare: 0.08,
    });
    this.addMesh(this.bodyGroup, hullGeo, this.paintMat, 0, 0, 0);

    // Sculpted beveled hood powerdome
    const domeGeo = createBeveledPlateGeometry(0.76, 1.32, 0.07, 0.035);
    this.addMesh(this.bodyGroup, domeGeo, this.paintMat, 0, 0.80, -1.24, 0.08, 0, 0);

    // Smooth beveled rear fender haunches
    const haunchGeo = createRoundedHaunchGeometry(0.20, 1.24, 0.34);
    for (const side of [-1, 1]) {
      this.addMesh(
        this.bodyGroup,
        haunchGeo.clone(),
        this.paintMat,
        side * 0.88,
        0.58,
        spec.wheelbase * 0.5 - 0.05,
        0,
        0,
        side * -0.10
      );
    }

    // Flowing fastback glass canopy + carbon roof cap
    const cabinGeo = createSculptedCanopyGeometry(1.48, 2.18, 0.43, 0.52, 0.65);
    this.addMesh(this.bodyGroup, cabinGeo, this.glassMat, 0, 0.78, 0.16);
    const roofGeo = createBeveledPlateGeometry(1.16, 1.12, 0.055, 0.025);
    this.addMesh(this.bodyGroup, roofGeo, this.carbonMat, 0, 1.21, 0.24);

    // Dual vertical M kidney grilles
    for (const side of [-1, 1]) {
      this.addMesh(
        this.bodyGroup,
        createBeveledPlateGeometry(0.30, 0.06, 0.34, 0.02),
        this.carbonMat,
        side * 0.20,
        0.48,
        -L * 0.5 - 0.01,
        0.08,
        0,
        0,
        false
      );
    }

    // Quad-halo LED DRL headlights
    for (const side of [-1, 1]) {
      this.addMesh(
        this.bodyGroup,
        new THREE.BoxGeometry(0.16, 0.055, 0.08),
        this.headlightMat,
        side * 0.58,
        0.60,
        -L * 0.5 + 0.04,
        0,
        side * 0.16,
        0,
        false
      );
      this.addMesh(
        this.bodyGroup,
        new THREE.BoxGeometry(0.16, 0.055, 0.08),
        this.headlightMat,
        side * 0.76,
        0.61,
        -L * 0.5 + 0.09,
        0,
        side * 0.24,
        0,
        false
      );
    }

    // Swept carbon ducktail spoiler
    const spoilerGeo = createCurvedSpoilerGeometry(1.58, 0.20, 0.065);
    this.addMesh(this.bodyGroup, spoilerGeo, this.carbonMat, 0, 0.85, L * 0.5 - 0.12, -0.18, 0, 0);

    // L-shaped crimson taillights
    for (const side of [-1, 1]) {
      this.addMesh(
        this.bodyGroup,
        new THREE.BoxGeometry(0.50, 0.065, 0.06),
        this.taillightMat,
        side * 0.61,
        0.67,
        L * 0.5 + 0.01,
        0,
        side * -0.12,
        0,
        false
      );
    }

    this.addSharedLowerAeroAndExhaust(W, L, 'quadOuter');
  }

  private buildAMGGT(spec: CarSpec): void {
    const W = 1.95;
    const L = 4.62;

    const hullGeo = createSculptedBodyGeometry(W, L, {
      noseY: 0.43,
      hoodY: 0.74,
      beltY: 0.80,
      rearHaunchY: 0.86,
      tailY: 0.77,
      haunchFlare: 0.10,
    });
    this.addMesh(this.bodyGroup, hullGeo, this.paintMat, 0, 0, 0);

    const haunchGeo = createRoundedHaunchGeometry(0.22, 1.32, 0.34);
    for (const side of [-1, 1]) {
      this.addMesh(
        this.bodyGroup,
        haunchGeo.clone(),
        this.paintMat,
        side * 0.90,
        0.58,
        spec.wheelbase * 0.5 - 0.06,
        0,
        0,
        side * -0.12
      );
    }

    // Cab-backward sculpted teardrop canopy
    const cabinGeo = createSculptedCanopyGeometry(1.44, 1.96, 0.42, 0.58, 0.72);
    this.addMesh(this.bodyGroup, cabinGeo, this.glassMat, 0, 0.75, 0.48);
    this.addMesh(
      this.bodyGroup,
      createBeveledPlateGeometry(1.12, 0.96, 0.05, 0.025),
      this.paintMat,
      0,
      1.17,
      0.56
    );

    // Wide Panamericana grille + chrome centerpiece
    this.addMesh(
      this.bodyGroup,
      createBeveledPlateGeometry(1.04, 0.06, 0.28, 0.02),
      this.carbonMat,
      0,
      0.44,
      -L * 0.5 - 0.01,
      0.08,
      0,
      0,
      false
    );
    this.addMesh(
      this.bodyGroup,
      new THREE.BoxGeometry(1.0, 0.04, 0.07),
      this.chromeMat,
      0,
      0.45,
      -L * 0.5 - 0.02,
      0,
      0,
      0,
      false
    );

    for (const side of [-1, 1]) {
      this.addMesh(
        this.bodyGroup,
        new THREE.BoxGeometry(0.36, 0.07, 0.10),
        this.headlightMat,
        side * 0.68,
        0.58,
        -L * 0.5 + 0.08,
        0,
        side * 0.28,
        side * -0.12,
        false
      );
    }

    this.addMesh(
      this.bodyGroup,
      new THREE.BoxGeometry(1.62, 0.05, 0.06),
      this.taillightMat,
      0,
      0.66,
      L * 0.5 + 0.01,
      0,
      0,
      0,
      false
    );

    this.addSharedLowerAeroAndExhaust(W, L, 'quadOuter');
  }

  private buildPorsche911(spec: CarSpec): void {
    const W = 1.90;
    const L = 4.52;

    const hullGeo = createSculptedBodyGeometry(W, L, {
      noseY: 0.42,
      hoodY: 0.69,
      beltY: 0.79,
      rearHaunchY: 0.85,
      tailY: 0.78,
      haunchFlare: 0.09,
    });
    this.addMesh(this.bodyGroup, hullGeo, this.paintMat, 0, 0, 0);

    // Sculpted raised front fender ridges framing the sloped frunk
    const fenderGeo = createRoundedHaunchGeometry(0.34, 1.32, 0.16);
    for (const side of [-1, 1]) {
      this.addMesh(
        this.bodyGroup,
        fenderGeo.clone(),
        this.paintMat,
        side * 0.70,
        0.66,
        -1.36,
        0.10,
        0,
        0
      );
    }

    // Iconic sweeping 911 fastback canopy
    const cabinGeo = createSculptedCanopyGeometry(1.42, 2.34, 0.45, 0.48, 0.82);
    this.addMesh(this.bodyGroup, cabinGeo, this.glassMat, 0, 0.74, 0.24);
    this.addMesh(
      this.bodyGroup,
      createBeveledPlateGeometry(1.10, 0.96, 0.05, 0.025),
      this.paintMat,
      0,
      1.18,
      0.04
    );

    // Angled round/oval Porsche headlights
    const lampGeo = new THREE.CylinderGeometry(0.135, 0.135, 0.07, 16);
    lampGeo.rotateX(Math.PI / 2 - 0.35);
    this.trackGeo(lampGeo);
    for (const side of [-1, 1]) {
      const lamp = new THREE.Mesh(lampGeo, this.headlightMat);
      lamp.position.set(side * 0.68, 0.62, -L * 0.5 + 0.26);
      lamp.rotation.y = side * 0.12;
      this.bodyGroup.add(lamp);
    }

    // GT3 swan-neck rear wing with contoured airfoil blade
    for (const side of [-1, 1]) {
      this.addMesh(
        this.bodyGroup,
        createBeveledPlateGeometry(0.04, 0.22, 0.32, 0.015),
        this.carbonMat,
        side * 0.42,
        0.92,
        L * 0.5 - 0.24,
        0.22,
        0,
        0
      );
    }
    const wingGeo = createCurvedSpoilerGeometry(1.84, 0.28, 0.045);
    this.addMesh(this.bodyGroup, wingGeo, this.carbonMat, 0, 1.07, L * 0.5 - 0.12, -0.10, 0, 0);

    for (const side of [-1, 1]) {
      this.addMesh(
        this.bodyGroup,
        createBeveledPlateGeometry(0.03, 0.32, 0.16, 0.01),
        this.paintMat,
        side * 0.92,
        1.05,
        L * 0.5 - 0.12,
        -0.08,
        0,
        0
      );
    }

    this.addMesh(
      this.bodyGroup,
      new THREE.BoxGeometry(1.66, 0.05, 0.06),
      this.taillightMat,
      0,
      0.66,
      L * 0.5 + 0.01,
      0,
      0,
      0,
      false
    );

    const rearHaunchGeo = createRoundedHaunchGeometry(0.20, 1.15, 0.32);
    for (const side of [-1, 1]) {
      this.addMesh(
        this.bodyGroup,
        rearHaunchGeo.clone(),
        this.paintMat,
        side * 0.87,
        0.56,
        spec.wheelbase * 0.5,
        0,
        0,
        side * -0.10
      );
    }

    this.addSharedLowerAeroAndExhaust(W, L, 'twinCenter');
  }

  private buildAudiR8(_spec: CarSpec): void {
    const W = 1.96;
    const L = 4.50;

    const hullGeo = createSculptedBodyGeometry(W, L, {
      noseY: 0.40,
      hoodY: 0.68,
      beltY: 0.77,
      rearHaunchY: 0.82,
      tailY: 0.75,
      haunchFlare: 0.09,
    });
    this.addMesh(this.bodyGroup, hullGeo, this.paintMat, 0, 0, 0);

    // Cab-forward sculpted mid-engine canopy
    const cabinGeo = createSculptedCanopyGeometry(1.44, 1.98, 0.40, 0.60, 0.55);
    this.addMesh(this.bodyGroup, cabinGeo, this.glassMat, 0, 0.74, -0.22);
    this.addMesh(
      this.bodyGroup,
      createBeveledPlateGeometry(1.14, 0.94, 0.045, 0.02),
      this.paintMat,
      0,
      1.14,
      -0.18
    );

    this.addMesh(
      this.bodyGroup,
      createBeveledPlateGeometry(1.20, 1.02, 0.04, 0.02),
      this.glassMat,
      0,
      0.77,
      1.16,
      -0.05,
      0,
      0
    );

    for (const side of [-1, 1]) {
      this.addMesh(
        this.bodyGroup,
        createBeveledPlateGeometry(0.08, 0.68, 0.54, 0.025),
        this.carbonMat,
        side * (W * 0.5 - 0.04),
        0.60,
        0.58,
        0.16,
        0,
        side * -0.10
      );
    }

    this.addMesh(
      this.bodyGroup,
      createBeveledPlateGeometry(1.04, 0.06, 0.25, 0.02),
      this.carbonMat,
      0,
      0.41,
      -L * 0.5 - 0.01,
      0.1,
      0,
      0,
      false
    );

    for (const side of [-1, 1]) {
      this.addMesh(
        this.bodyGroup,
        new THREE.BoxGeometry(0.38, 0.06, 0.09),
        this.headlightMat,
        side * 0.68,
        0.56,
        -L * 0.5 + 0.06,
        0,
        side * 0.20,
        side * -0.08,
        false
      );
    }

    const r8WingGeo = createCurvedSpoilerGeometry(1.70, 0.24, 0.04);
    this.addMesh(this.bodyGroup, r8WingGeo, this.carbonMat, 0, 0.92, L * 0.5 - 0.16, -0.08, 0, 0);
    for (const side of [-1, 1]) {
      this.addMesh(
        this.bodyGroup,
        new THREE.BoxGeometry(0.04, 0.16, 0.16),
        this.carbonMat,
        side * 0.45,
        0.82,
        L * 0.5 - 0.2,
        0,
        0,
        0
      );
      this.addMesh(
        this.bodyGroup,
        new THREE.BoxGeometry(0.54, 0.07, 0.06),
        this.taillightMat,
        side * 0.62,
        0.62,
        L * 0.5 + 0.01,
        0,
        side * -0.06,
        0,
        false
      );
    }

    this.addSharedLowerAeroAndExhaust(W, L, 'quadOval');
  }

  private buildAllWheels(spec: CarSpec): void {
    const halfBase = spec.wheelbase * 0.5;
    const halfTrack = spec.trackWidth * 0.5;
    const radius = spec.wheelRadius;
    const width = 0.27;

    const tireGeo = this.trackGeo(new THREE.CylinderGeometry(radius, radius, width, 24));
    tireGeo.rotateZ(Math.PI / 2);

    const rimBarrelGeo = this.trackGeo(
      new THREE.CylinderGeometry(radius * 0.67, radius * 0.67, width + 0.012, 18)
    );
    rimBarrelGeo.rotateZ(Math.PI / 2);

    const discGeo = this.trackGeo(
      new THREE.CylinderGeometry(radius * 0.56, radius * 0.56, 0.04, 18)
    );
    discGeo.rotateZ(Math.PI / 2);

    const spokeGeo = this.trackGeo(new THREE.BoxGeometry(0.045, radius * 1.24, 0.045));
    const caliperGeo = this.trackGeo(new THREE.BoxGeometry(0.08, 0.16, 0.11));

    const createWheelAssembly = (
      x: number,
      z: number,
      isFront: boolean,
      sideSign: number
    ): void => {
      const knuckle = new THREE.Group();
      knuckle.position.set(x, radius, z);

      const caliper = new THREE.Mesh(caliperGeo, this.caliperMat);
      caliper.position.set(sideSign * 0.03, 0.02, isFront ? 0.15 : -0.15);
      knuckle.add(caliper);

      const spinGroup = new THREE.Group();
      const tire = new THREE.Mesh(tireGeo, this.tireMat);
      tire.castShadow = true;
      tire.receiveShadow = true;
      spinGroup.add(tire);

      const disc = new THREE.Mesh(discGeo, this.discMat);
      disc.position.x = sideSign * 0.02;
      spinGroup.add(disc);

      const rim = new THREE.Mesh(rimBarrelGeo, this.rimMat);
      rim.scale.set(0.95, 0.25, 0.25);
      spinGroup.add(rim);

      for (let s = 0; s < 5; s++) {
        const spoke = new THREE.Mesh(spokeGeo, this.rimMat);
        spoke.position.x = sideSign * (width * 0.45);
        spoke.rotation.x = (s / 5) * Math.PI * 2;
        spinGroup.add(spoke);
      }

      const lipGeo = this.trackGeo(new THREE.TorusGeometry(radius * 0.65, 0.025, 8, 20));
      lipGeo.rotateY(Math.PI / 2);
      const lip = new THREE.Mesh(lipGeo, this.rimMat);
      lip.position.x = sideSign * (width * 0.46);
      spinGroup.add(lip);

      knuckle.add(spinGroup);
      this.wheelBaseOffsetsY.push(spinGroup.position.y);
      this.wheelSpinNodes.push(spinGroup);
      if (isFront) {
        this.frontWheelSteerNodes.push(knuckle);
      }
      this.root.add(knuckle);
    };

    createWheelAssembly(-halfTrack, -halfBase, true, -1);
    createWheelAssembly(halfTrack, -halfBase, true, 1);
    createWheelAssembly(-halfTrack, halfBase, false, -1);
    createWheelAssembly(halfTrack, halfBase, false, 1);
  }

  public dispose(): void {
    this.clearCurrentModel();
    this.brakeGlowTexture.dispose();
    this.brakeGlowGeo.dispose();
    this.brakeGlowMat.dispose();
    this.headlightConeTexture.dispose();
    this.headlightConeGeo.dispose();
    this.headlightConeMat.dispose();
    this.headlightPoolGeo.dispose();
    this.headlightPoolMat.dispose();
    this.paintMat.dispose();
    this.glassMat.dispose();
    this.carbonMat.dispose();
    this.chromeMat.dispose();
    this.tireMat.dispose();
    this.rimMat.dispose();
    this.caliperMat.dispose();
    this.discMat.dispose();
    this.headlightMat.dispose();
    this.taillightMat.dispose();
  }
}

function disposeObjectTree(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      mesh.geometry?.dispose();
    }
  });
}

function createRadialGlowTexture(innerRgba: string, midRgba: string): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(
    size * 0.5,
    size * 0.4,
    2,
    size * 0.5,
    size * 0.48,
    size * 0.48
  );
  grad.addColorStop(0.0, innerRgba);
  grad.addColorStop(0.45, midRgba);
  grad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createBeamConeTexture(): THREE.CanvasTexture {
  const width = 64;
  const height = 128;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0.0, 'rgba(255, 244, 215, 0.65)');
  grad.addColorStop(0.35, 'rgba(255, 236, 195, 0.28)');
  grad.addColorStop(1.0, 'rgba(255, 230, 180, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

interface SculptedBodyProfile {
  noseY: number;
  hoodY: number;
  beltY: number;
  rearHaunchY: number;
  tailY: number;
  haunchFlare: number;
}

/**
 * Builds a beveled, contoured side-profile sports coupe hull via ExtrudeGeometry
 * so nose, hood, beltline, and rear haunches flow smoothly with clearcoat reflections.
 */
function createSculptedBodyGeometry(
  width: number,
  length: number,
  p: SculptedBodyProfile
): THREE.BufferGeometry {
  const halfL = length * 0.5;
  const baseBottom = 0.23;

  const shape = new THREE.Shape();
  shape.moveTo(-halfL + 0.08, baseBottom);
  shape.lineTo(halfL - 0.06, baseBottom);
  shape.quadraticCurveTo(halfL + 0.02, baseBottom + 0.18, halfL - 0.02, p.tailY);
  shape.bezierCurveTo(
    halfL * 0.62,
    p.rearHaunchY + 0.04,
    halfL * 0.22,
    p.beltY + 0.02,
    -halfL * 0.22,
    p.beltY
  );
  shape.bezierCurveTo(
    -halfL * 0.55,
    p.hoodY + 0.03,
    -halfL * 0.85,
    p.hoodY - 0.10,
    -halfL + 0.02,
    p.noseY
  );
  shape.quadraticCurveTo(-halfL - 0.02, baseBottom + 0.12, -halfL + 0.08, baseBottom);

  const bevelSize = 0.11;
  const innerDepth = Math.max(0.4, width - bevelSize * 2 - 0.10);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerDepth,
    bevelEnabled: true,
    bevelThickness: bevelSize,
    bevelSize: 0.09,
    bevelSegments: 4,
    curveSegments: 14,
  });

  geo.translate(0, 0, -innerDepth * 0.5);
  geo.rotateY(-Math.PI / 2);

  // Subtle automotive tumblehome & muscular rear haunch flare
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const zNorm = z / halfL;

    // Taper nose width cleanly
    if (zNorm < -0.35) {
      const f = (-zNorm - 0.35) / 0.65;
      x *= 1.0 - f * 0.09;
    }
    // Muscular rear haunch swell over rear axle
    if (zNorm > 0.15 && zNorm < 0.85) {
      const h = Math.sin(((zNorm - 0.15) / 0.70) * Math.PI);
      x *= 1.0 + h * p.haunchFlare;
    }
    // Gentle upper beltline tumblehome
    if (y > 0.55) {
      x *= 0.94;
    }

    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a flowing beveled fastback glass canopy via ExtrudeGeometry.
 */
function createSculptedCanopyGeometry(
  width: number,
  length: number,
  height: number,
  frontRake: number,
  rearRake: number
): THREE.BufferGeometry {
  const halfL = length * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-halfL, 0);
  shape.lineTo(halfL, 0);
  shape.quadraticCurveTo(
    halfL * (1 - rearRake * 0.35),
    height * 0.82,
    halfL * (1 - rearRake),
    height
  );
  shape.lineTo(-halfL * (1 - frontRake), height);
  shape.quadraticCurveTo(
    -halfL * (1 - frontRake * 0.25),
    height * 0.72,
    -halfL,
    0
  );

  const bevel = 0.08;
  const innerDepth = Math.max(0.3, width - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerDepth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: 0.05,
    bevelSegments: 4,
    curveSegments: 12,
  });

  geo.translate(0, 0, -innerDepth * 0.5);
  geo.rotateY(-Math.PI / 2);

  // Tumblehome roof narrowing for sporty greenhouse silhouette
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const yFrac = THREE.MathUtils.clamp(y / Math.max(0.1, height), 0, 1);
    x *= 1.0 - yFrac * 0.18;
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

function createRoundedHaunchGeometry(
  width: number,
  length: number,
  height: number
): THREE.BufferGeometry {
  const halfL = length * 0.5;
  const halfH = height * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-halfL, -halfH);
  shape.lineTo(halfL, -halfH);
  shape.quadraticCurveTo(halfL * 0.9, halfH, 0, halfH);
  shape.quadraticCurveTo(-halfL * 0.9, halfH, -halfL, -halfH);

  const innerDepth = Math.max(0.04, width - 0.06);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerDepth,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.04,
    bevelSegments: 3,
    curveSegments: 10,
  });
  geo.translate(0, 0, -innerDepth * 0.5);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function createCurvedSpoilerGeometry(
  width: number,
  chord: number,
  thickness: number
): THREE.BufferGeometry {
  const halfC = chord * 0.5;
  const halfT = thickness * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-halfC, 0);
  shape.quadraticCurveTo(0, halfT * 1.4, halfC, -halfT * 0.3);
  shape.quadraticCurveTo(0, -halfT * 0.6, -halfC, 0);

  const innerDepth = Math.max(0.2, width - 0.06);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerDepth,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.02,
    bevelSegments: 3,
    curveSegments: 10,
  });
  geo.translate(0, 0, -innerDepth * 0.5);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function createBeveledPlateGeometry(
  width: number,
  length: number,
  height: number,
  bevel: number
): THREE.BufferGeometry {
  const halfW = Math.max(0.01, width * 0.5 - bevel);
  const halfH = Math.max(0.01, height * 0.5 - bevel);
  const shape = new THREE.Shape();
  shape.moveTo(-halfW, -halfH);
  shape.lineTo(halfW, -halfH);
  shape.lineTo(halfW, halfH);
  shape.lineTo(-halfW, halfH);
  shape.closePath();

  const innerL = Math.max(0.01, length - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerL,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -innerL * 0.5);
  geo.computeVertexNormals();
  return geo;
}

function createMetallicFlakeNormalMap(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let i = 0; i < size * size; i++) {
    const r1 = Math.sin(i * 12.9898) * 43758.5453;
    const r2 = Math.sin(i * 78.233) * 24634.6345;
    const p = i * 4;
    d[p] = 128 + ((r1 - Math.floor(r1)) - 0.5) * 38;
    d[p + 1] = 128 + ((r2 - Math.floor(r2)) - 0.5) * 38;
    d[p + 2] = 248;
    d[p + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 8);
  tex.needsUpdate = true;
  return tex;
}
