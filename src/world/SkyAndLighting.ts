import * as THREE from 'three';
import { OceanLightingState } from './Ocean';
import { BlendedBiomeState, blendBiomeConfigs, createBlendedBiomeState } from './biomes';
import { RouteBiomeWeights } from './HighwaySpline';
import { AIR_CLARITY } from '../core/quality';

export type TimeSpeedMode = 'live' | 'fast' | 'pause';

interface SkyKeyframe {
  hour: number;
  sunDir: [number, number, number];
  sunColor: number;
  sunIntensity: number;
  hemiSkyColor: number;
  hemiGroundColor: number;
  hemiIntensity: number;
  fillColor: number;
  fillIntensity: number;
  zenithColor: number;
  midSkyColor: number;
  horizonColor: number;
  oceanReflectColor: number;
  sandBounceColor: number;
  skySunColor: number;
  cloudLightColor: number;
  cloudShadowColor: number;
  fogColor: number;
  fogDensity: number;
  exposure: number;
  oceanDeepColor: number;
  oceanMidColor: number;
  oceanShallowColor: number;
  oceanSunGlitter: number;
  nightFactor: number;
}

const KEYFRAMES: SkyKeyframe[] = [
  {
    hour: 0.0,
    sunDir: [-0.45, 0.28, -0.85],
    sunColor: 0x6f92cc,
    sunIntensity: 0.85,
    hemiSkyColor: 0x2c477d,
    hemiGroundColor: 0x181c26,
    hemiIntensity: 0.72,
    fillColor: 0x3e598c,
    fillIntensity: 0.52,
    zenithColor: 0x050a18,
    midSkyColor: 0x0e1c3d,
    horizonColor: 0x233863,
    oceanReflectColor: 0x081930,
    sandBounceColor: 0x1e2230,
    skySunColor: 0x8cb5f2,
    cloudLightColor: 0x455880,
    cloudShadowColor: 0x131b30,
    fogColor: 0x0f1f3d,
    fogDensity: 0.00022,
    exposure: 1.15,
    oceanDeepColor: 0x020f1e,
    oceanMidColor: 0x061f36,
    oceanShallowColor: 0x103b52,
    oceanSunGlitter: 0.32,
    nightFactor: 1.0,
  },
  {
    hour: 5.8,
    sunDir: [0.68, 0.08, -0.73],
    sunColor: 0xffc096,
    sunIntensity: 2.2,
    hemiSkyColor: 0x7aa8e0,
    hemiGroundColor: 0xb5967e,
    hemiIntensity: 0.85,
    fillColor: 0x8bb2e6,
    fillIntensity: 0.7,
    zenithColor: 0x183c78,
    midSkyColor: 0x5c84b8,
    horizonColor: 0xf7b98f,
    oceanReflectColor: 0x1e4f6b,
    sandBounceColor: 0xa88a6f,
    skySunColor: 0xffe0be,
    cloudLightColor: 0xffe8d2,
    cloudShadowColor: 0x7384a6,
    fogColor: 0xd6e1f0,
    fogDensity: 0.00028,
    exposure: 1.02,
    oceanDeepColor: 0x072d44,
    oceanMidColor: 0x115269,
    oceanShallowColor: 0x2e7e8a,
    oceanSunGlitter: 0.9,
    nightFactor: 0.35,
  },
  {
    hour: 10.5, // Default: Crystal-Clear Alpine Morning (AQI 1)
    sunDir: [0.46, 0.68, -0.57],
    sunColor: 0xfffaf0,
    sunIntensity: 3.15,
    hemiSkyColor: 0x84c2ff,
    hemiGroundColor: 0xc4bfa8,
    hemiIntensity: 1.05,
    fillColor: 0xa8d4ff,
    fillIntensity: 0.72,
    zenithColor: 0x1354b5,
    midSkyColor: 0x549ee8,
    horizonColor: 0xdceeff,
    oceanReflectColor: 0x0d7496,
    sandBounceColor: 0xc9be9e,
    skySunColor: 0xfffcf2,
    cloudLightColor: 0xffffff,
    cloudShadowColor: 0x9cb8d4,
    fogColor: 0xdceeff,
    fogDensity: 0.00018,
    exposure: 0.98,
    oceanDeepColor: 0x044b75,
    oceanMidColor: 0x0882a3,
    oceanShallowColor: 0x25c9cc,
    oceanSunGlitter: 0.85,
    nightFactor: 0.0,
  },
  {
    hour: 13.8,
    sunDir: [0.22, 0.88, -0.42],
    sunColor: 0xfffcf5,
    sunIntensity: 3.25,
    hemiSkyColor: 0x8ac6ff,
    hemiGroundColor: 0xc9c2ab,
    hemiIntensity: 1.08,
    fillColor: 0xb0dbff,
    fillIntensity: 0.72,
    zenithColor: 0x104eb0,
    midSkyColor: 0x4d99e6,
    horizonColor: 0xd4ebff,
    oceanReflectColor: 0x0d789c,
    sandBounceColor: 0xcdc0a2,
    skySunColor: 0xffffff,
    cloudLightColor: 0xffffff,
    cloudShadowColor: 0x97b4d1,
    fogColor: 0xd4ebff,
    fogDensity: 0.00016,
    exposure: 0.97,
    oceanDeepColor: 0x044f7c,
    oceanMidColor: 0x0987a8,
    oceanShallowColor: 0x28cecf,
    oceanSunGlitter: 0.8,
    nightFactor: 0.0,
  },
  {
    hour: 17.75, // Clean Golden Hour
    sunDir: [0.66, 0.19, -0.72],
    sunColor: 0xffd299,
    sunIntensity: 2.95,
    hemiSkyColor: 0x7cb8f0,
    hemiGroundColor: 0xc8a986,
    hemiIntensity: 0.92,
    fillColor: 0x96c0e8,
    fillIntensity: 0.78,
    zenithColor: 0x164a85,
    midSkyColor: 0x5d8fc4,
    horizonColor: 0xf4c798,
    oceanReflectColor: 0x165a78,
    sandBounceColor: 0xb89c78,
    skySunColor: 0xffe8c2,
    cloudLightColor: 0xffefd6,
    cloudShadowColor: 0x8396ad,
    fogColor: 0xe6dac9,
    fogDensity: 0.00026,
    exposure: 1.02,
    oceanDeepColor: 0x063b54,
    oceanMidColor: 0x0c637a,
    oceanShallowColor: 0x2299a3,
    oceanSunGlitter: 1.05,
    nightFactor: 0.2,
  },
  {
    hour: 18.9, // Clean Sunset (warm coral horizon, no muddy purple cast)
    sunDir: [0.74, 0.10, -0.66],
    sunColor: 0xffa87c,
    sunIntensity: 2.6,
    hemiSkyColor: 0x8aa0d8,
    hemiGroundColor: 0xb88c74,
    hemiIntensity: 0.85,
    fillColor: 0x7fa0dc,
    fillIntensity: 0.82,
    zenithColor: 0x1d346b,
    midSkyColor: 0x6c6fa6,
    horizonColor: 0xf7a882,
    oceanReflectColor: 0x244166,
    sandBounceColor: 0xa67e6a,
    skySunColor: 0xffdbb0,
    cloudLightColor: 0xffcbb0,
    cloudShadowColor: 0x5a648a,
    fogColor: 0xcfbed2,
    fogDensity: 0.00028,
    exposure: 1.06,
    oceanDeepColor: 0x0b284c,
    oceanMidColor: 0x185175,
    oceanShallowColor: 0x3b8a9e,
    oceanSunGlitter: 1.2,
    nightFactor: 0.55,
  },
  {
    hour: 20.4, // Clear Blue Hour Night
    sunDir: [-0.45, 0.25, -0.85],
    sunColor: 0x789cd4,
    sunIntensity: 0.92,
    hemiSkyColor: 0x36528a,
    hemiGroundColor: 0x1c212c,
    hemiIntensity: 0.78,
    fillColor: 0x49669e,
    fillIntensity: 0.58,
    zenithColor: 0x070d1e,
    midSkyColor: 0x13244a,
    horizonColor: 0x264170,
    oceanReflectColor: 0x0a1e38,
    sandBounceColor: 0x272a38,
    skySunColor: 0x8bb4f0,
    cloudLightColor: 0x526996,
    cloudShadowColor: 0x16213b,
    fogColor: 0x142442,
    fogDensity: 0.00024,
    exposure: 1.16,
    oceanDeepColor: 0x031122,
    oceanMidColor: 0x07243d,
    oceanShallowColor: 0x13455e,
    oceanSunGlitter: 0.35,
    nightFactor: 1.0,
  },
  {
    hour: 24.0,
    sunDir: [-0.45, 0.28, -0.85],
    sunColor: 0x6f92cc,
    sunIntensity: 0.85,
    hemiSkyColor: 0x2c477d,
    hemiGroundColor: 0x181c26,
    hemiIntensity: 0.72,
    fillColor: 0x3e598c,
    fillIntensity: 0.52,
    zenithColor: 0x050a18,
    midSkyColor: 0x0e1c3d,
    horizonColor: 0x233863,
    oceanReflectColor: 0x081930,
    sandBounceColor: 0x1e2230,
    skySunColor: 0x8cb5f2,
    cloudLightColor: 0x455880,
    cloudShadowColor: 0x131b30,
    fogColor: 0x0f1f3d,
    fogDensity: 0.00022,
    exposure: 1.15,
    oceanDeepColor: 0x020f1e,
    oceanMidColor: 0x061f36,
    oceanShallowColor: 0x103b52,
    oceanSunGlitter: 0.32,
    nightFactor: 1.0,
  },
];

export interface SkyAndLightingOptions {
  scene: THREE.Scene;
  webgl: THREE.WebGLRenderer;
  initialHour?: number;
}

/**
 * Manages the living 24-hour solar sky dome with drifting volumetric-style
 * procedural FBM clouds, live PMREM reflections, hemisphere/fill lighting,
 * and automatic Night/Dusk lighting factor.
 */
export class SkyAndLighting {
  public readonly skyMesh: THREE.Mesh;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly fillLight: THREE.DirectionalLight;
  public readonly currentSunDir = new THREE.Vector3();

  public timeHours = 10.5;
  public speedMode: TimeSpeedMode = 'live';
  public nightFactor = 0;

  public readonly oceanState: OceanLightingState = {
    sunDir: new THREE.Vector3(),
    deepColor: new THREE.Color(),
    midColor: new THREE.Color(),
    shallowColor: new THREE.Color(),
    horizonColor: new THREE.Color(),
    zenithColor: new THREE.Color(),
    sunColor: new THREE.Color(),
    fogColor: new THREE.Color(),
    fogDensity: 0.0008,
    sunGlitter: 0.85,
  };

  private readonly scene: THREE.Scene;
  private readonly webgl: THREE.WebGLRenderer;
  private readonly skyGeo: THREE.SphereGeometry;
  private readonly skyMat: THREE.ShaderMaterial;
  private readonly pmremGenerator: THREE.PMREMGenerator;
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private lastBakedHour = -999;
  private lastBakedStageId = -1;
  private mistWeight = 0;
  private inTunnelFactor = 0;
  private readonly blendedBiome: BlendedBiomeState = createBlendedBiomeState();
  public readonly distantHazeColor = new THREE.Color(0x90aec6);
  private readonly lastBiomeWeights: RouteBiomeWeights = [1, 0, 0, 0, 0, 0];

  // Sun lens flare sprite group (visible when sun is in front of camera)
  private readonly sunFlareSprite: THREE.Sprite;
  private readonly sunFlareMat: THREE.SpriteMaterial;
  private readonly sunFlareTex: THREE.CanvasTexture;
  private readonly flareDir = new THREE.Vector3();
  private readonly camForward = new THREE.Vector3();

  // Pre-allocated scratch colors
  private readonly cA = new THREE.Color();
  private readonly cB = new THREE.Color();
  private readonly mistDayColor = new THREE.Color(0x9fb8c9);
  private readonly mistNightColor = new THREE.Color(0x1f2f47);
  private readonly mistScratch = new THREE.Color();
  private readonly dirA = new THREE.Vector3();
  private readonly dirB = new THREE.Vector3();

  constructor(options: SkyAndLightingOptions) {
    this.scene = options.scene;
    this.webgl = options.webgl;
    this.timeHours = options.initialHour ?? 10.5;

    this.skyGeo = new THREE.SphereGeometry(2200, 44, 26);
    this.skyMat = createLivingSkyMaterial(new THREE.Vector3(0.46, 0.68, -0.57));
    this.skyMesh = new THREE.Mesh(this.skyGeo, this.skyMat);
    this.skyMesh.frustumCulled = false;
    this.skyMesh.renderOrder = -1000;
    this.scene.add(this.skyMesh);

    this.hemiLight = new THREE.HemisphereLight(0x90c7f5, 0xd1b794, 0.95);
    this.scene.add(this.hemiLight);

    this.fillLight = new THREE.DirectionalLight(0xb5d8f7, 0.68);
    this.scene.add(this.fillLight);

    this.pmremGenerator = new THREE.PMREMGenerator(options.webgl);
    this.pmremGenerator.compileEquirectangularShader();

    this.sunFlareTex = createSunFlareTexture();
    this.sunFlareMat = new THREE.SpriteMaterial({
      map: this.sunFlareTex,
      color: 0xffe4ad,
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    });
    this.sunFlareSprite = new THREE.Sprite(this.sunFlareMat);
    this.sunFlareSprite.scale.set(540, 540, 1);
    this.sunFlareSprite.renderOrder = 999;
    this.scene.add(this.sunFlareSprite);
  }

  public setSpeedMode(mode: TimeSpeedMode): void {
    this.speedMode = mode;
  }

  public setTimeHours(hour: number, sunLight: THREE.DirectionalLight, forceBake = true): void {
    this.timeHours = ((hour % 24) + 24) % 24;
    this.evaluateAtCurrentTime(sunLight, forceBake);
  }

  public update(
    cameraPosition: THREE.Vector3,
    dt: number,
    elapsedSeconds: number,
    sunLight: THREE.DirectionalLight,
    mistWeight = 0,
    routeBiomeWeights?: RouteBiomeWeights,
    inTunnel = false,
    camera?: THREE.Camera,
    stageId = 1
  ): void {
    this.skyMesh.position.copy(cameraPosition);
    this.skyMat.uniforms.uCloudTime.value = elapsedSeconds;
    this.mistWeight = THREE.MathUtils.clamp(mistWeight, 0, 1);

    if (routeBiomeWeights) {
      for (let i = 0; i < 6; i++) this.lastBiomeWeights[i] = routeBiomeWeights[i];
    }
    blendBiomeConfigs(this.lastBiomeWeights, this.blendedBiome);

    // Smooth eye-adaptation when entering / leaving the stone tunnel
    const targetTunnel = inTunnel ? 1 : 0;
    this.inTunnelFactor += (targetTunnel - this.inTunnelFactor) * Math.min(1, 3.2 * Math.max(dt, 0.016));

    if (this.speedMode !== 'pause') {
      const rate = this.speedMode === 'fast' ? 0.55 : 0.032; // live = 24h in ~12.5 min
      this.timeHours = (this.timeHours + rate * dt) % 24;
    }

    const stageChanged = stageId !== this.lastBakedStageId;
    if (stageChanged) this.lastBakedStageId = stageId;
    this.evaluateAtCurrentTime(sunLight, stageChanged);

    // Position sun flare sprite along sun direction & fade when behind camera / in tunnel / night
    this.sunFlareSprite.position.copy(cameraPosition).addScaledVector(this.currentSunDir, 1900);
    if (camera) {
      camera.getWorldDirection(this.camForward);
      const facing = this.camForward.dot(this.flareDir.copy(this.currentSunDir));
      const vis = THREE.MathUtils.smoothstep(facing, 0.25, 0.85) * (1 - this.nightFactor) * (1 - this.inTunnelFactor);
      this.sunFlareMat.opacity = vis * 0.55;
      this.sunFlareSprite.visible = vis > 0.01;
    }
  }

  private evaluateAtCurrentTime(sunLight: THREE.DirectionalLight, forceBake: boolean): void {
    let k0 = KEYFRAMES[0];
    let k1 = KEYFRAMES[KEYFRAMES.length - 1];
    for (let i = 0; i < KEYFRAMES.length - 1; i++) {
      if (this.timeHours >= KEYFRAMES[i].hour && this.timeHours <= KEYFRAMES[i + 1].hour) {
        k0 = KEYFRAMES[i];
        k1 = KEYFRAMES[i + 1];
        break;
      }
    }

    const span = Math.max(0.0001, k1.hour - k0.hour);
    const t = THREE.MathUtils.clamp((this.timeHours - k0.hour) / span, 0, 1);
    const smoothT = t * t * (3 - 2 * t);

    this.dirA.set(...k0.sunDir).normalize();
    this.dirB.set(...k1.sunDir).normalize();
    this.currentSunDir.lerpVectors(this.dirA, this.dirB, smoothT);
    // Apply subtle per-stage sun elevation bias (cool low lakeside -> crisp high pass -> warm vineyard)
    this.currentSunDir.y = THREE.MathUtils.clamp(
      this.currentSunDir.y + this.blendedBiome.sunElevationBias * (1 - this.nightFactor),
      0.06,
      0.98
    );
    this.currentSunDir.normalize();

    const lerpCol = (hexA: number, hexB: number, out: THREE.Color): THREE.Color => {
      this.cA.setHex(hexA);
      this.cB.setHex(hexB);
      return out.copy(this.cA).lerp(this.cB, smoothT);
    };

    const u = this.skyMat.uniforms;
    const dayBlend = this.blendedBiome.skyBlendStrength * (1 - this.nightFactor * 0.85);
    u.uSunDir.value.copy(this.currentSunDir);
    lerpCol(k0.zenithColor, k1.zenithColor, u.uZenithColor.value).lerp(
      this.blendedBiome.skyZenithTint,
      dayBlend
    );
    lerpCol(k0.midSkyColor, k1.midSkyColor, u.uMidSkyColor.value).lerp(
      this.blendedBiome.skyMidTint,
      dayBlend
    );
    lerpCol(k0.horizonColor, k1.horizonColor, u.uHorizonColor.value).lerp(
      this.blendedBiome.skyHorizonTint,
      dayBlend
    );
    lerpCol(k0.oceanReflectColor, k1.oceanReflectColor, u.uOceanReflectColor.value);
    lerpCol(k0.sandBounceColor, k1.sandBounceColor, u.uSandBounceColor.value);
    lerpCol(k0.skySunColor, k1.skySunColor, u.uSunColor.value);
    lerpCol(k0.cloudLightColor, k1.cloudLightColor, u.uCloudLightColor.value);
    lerpCol(k0.cloudShadowColor, k1.cloudShadowColor, u.uCloudShadowColor.value);

    lerpCol(k0.sunColor, k1.sunColor, sunLight.color).lerp(
      this.blendedBiome.sunColorTint,
      0.32 * (1 - this.nightFactor)
    );
    sunLight.intensity =
      THREE.MathUtils.lerp(k0.sunIntensity, k1.sunIntensity, smoothT) *
      THREE.MathUtils.lerp(this.blendedBiome.sunIntensityMult, 1.0, this.nightFactor);

    lerpCol(k0.hemiSkyColor, k1.hemiSkyColor, this.hemiLight.color).lerp(
      this.blendedBiome.hemiSkyTint,
      0.32 * (1 - this.nightFactor)
    );
    lerpCol(k0.hemiGroundColor, k1.hemiGroundColor, this.hemiLight.groundColor).lerp(
      this.blendedBiome.hemiGroundTint,
      0.32 * (1 - this.nightFactor)
    );
    this.hemiLight.intensity = THREE.MathUtils.lerp(k0.hemiIntensity, k1.hemiIntensity, smoothT);

    lerpCol(k0.fillColor, k1.fillColor, this.fillLight.color);
    this.fillLight.intensity = THREE.MathUtils.lerp(k0.fillIntensity, k1.fillIntensity, smoothT);
    this.fillLight.position
      .copy(this.currentSunDir)
      .multiplyScalar(-1)
      .setY(0.45)
      .normalize()
      .multiplyScalar(60);

    this.nightFactor = THREE.MathUtils.lerp(k0.nightFactor, k1.nightFactor, smoothT);

    // Crystal-clear AQI 1 atmospheric perspective controlled by AIR_CLARITY in src/core/quality.ts
    const hazeAmount = Math.max(0, Math.min(1, 1 - AIR_CLARITY));
    const baseFogDensity = THREE.MathUtils.lerp(k0.fogDensity, k1.fogDensity, smoothT);
    const fogDensity =
      baseFogDensity * (1 + hazeAmount * 3.8 + this.mistWeight * 0.12 * hazeAmount);

    this.distantHazeColor
      .copy(u.uHorizonColor.value)
      .lerp(this.mistDayColor, 0.15 * (1 - this.nightFactor))
      .lerp(this.mistNightColor, this.nightFactor * 0.65);

    if (this.scene.fog instanceof THREE.FogExp2) {
      // Sample fog colour directly from clean horizon sky so distant mountains fade to soft blue, not grey/orange
      lerpCol(k0.fogColor, k1.fogColor, this.scene.fog.color).lerp(u.uHorizonColor.value, 0.65);
      if (this.mistWeight > 0.01 && hazeAmount > 0.01) {
        this.mistScratch.copy(this.mistDayColor).lerp(this.mistNightColor, this.nightFactor);
        this.scene.fog.color.lerp(this.mistScratch, this.mistWeight * 0.25 * hazeAmount);
      }
      this.scene.fog.density = fogDensity;
    }

    // Smooth exposure adaptation: brightens gently inside the dark tunnel, settles outside
    const baseExp =
      THREE.MathUtils.lerp(k0.exposure, k1.exposure, smoothT) +
      this.blendedBiome.exposureBias * (1 - this.nightFactor);
    this.webgl.toneMappingExposure = baseExp + this.inTunnelFactor * 0.36;

    // Update Ocean lighting struct
    this.oceanState.sunDir.copy(this.currentSunDir);
    lerpCol(k0.oceanDeepColor, k1.oceanDeepColor, this.oceanState.deepColor);
    lerpCol(k0.oceanMidColor, k1.oceanMidColor, this.oceanState.midColor);
    lerpCol(k0.oceanShallowColor, k1.oceanShallowColor, this.oceanState.shallowColor);
    this.oceanState.horizonColor.copy(u.uHorizonColor.value);
    this.oceanState.zenithColor.copy(u.uZenithColor.value);
    this.oceanState.sunColor.copy(u.uSunColor.value);
    lerpCol(k0.fogColor, k1.fogColor, this.oceanState.fogColor);
    if (this.mistWeight > 0.01) {
      this.oceanState.fogColor.lerp(this.mistScratch, this.mistWeight * 0.42);
    }
    this.oceanState.fogDensity = fogDensity;
    this.oceanState.sunGlitter = THREE.MathUtils.lerp(k0.oceanSunGlitter, k1.oceanSunGlitter, smoothT);

    // Sync scene clear color with horizon so no stray unrendered pixel ever flashes pure black
    this.scene.background = u.uHorizonColor.value;

    // Rebake PMREM reflections only every ~15 in-game minutes or on manual jump
    let hourDiff = Math.abs(this.timeHours - this.lastBakedHour);
    if (hourDiff > 12) hourDiff = 24 - hourDiff;
    if (forceBake || hourDiff >= 0.25) {
      this.lastBakedHour = this.timeHours;
      this.bakeEnvironment();
    }
  }

  public bakeEnvironment(): void {
    const envScene = new THREE.Scene();
    const envGeo = new THREE.SphereGeometry(40, 28, 18);
    const envMesh = new THREE.Mesh(envGeo, this.skyMat);
    envScene.add(envMesh);

    const prevTarget = this.envRenderTarget;
    this.envRenderTarget = this.pmremGenerator.fromScene(envScene, 0.025);
    this.scene.environment = this.envRenderTarget.texture;
    this.scene.environmentIntensity = THREE.MathUtils.lerp(1.15, 0.9, this.nightFactor);

    envGeo.dispose();
    if (prevTarget) {
      prevTarget.dispose();
    }
  }

  public dispose(): void {
    this.scene.remove(this.skyMesh);
    this.scene.remove(this.sunFlareSprite);
    this.scene.remove(this.hemiLight);
    this.scene.remove(this.fillLight);

    if (this.envRenderTarget) {
      this.envRenderTarget.dispose();
      this.envRenderTarget = null;
    }
    this.sunFlareTex.dispose();
    this.sunFlareMat.dispose();
    this.pmremGenerator.dispose();
    this.skyGeo.dispose();
    this.skyMat.dispose();
  }
}

function createSunFlareTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 4, 128, 128, 126);
  grad.addColorStop(0.0, 'rgba(255, 252, 240, 0.95)');
  grad.addColorStop(0.14, 'rgba(255, 224, 160, 0.55)');
  grad.addColorStop(0.45, 'rgba(255, 195, 120, 0.16)');
  grad.addColorStop(1.0, 'rgba(255, 175, 95, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createLivingSkyMaterial(sunDirection: THREE.Vector3): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    uniforms: {
      uCloudTime: { value: 0 },
      uSunDir: { value: sunDirection.clone().normalize() },
      uZenithColor: { value: new THREE.Color(0x1c65b5) },
      uMidSkyColor: { value: new THREE.Color(0x65a7e6) },
      uHorizonColor: { value: new THREE.Color(0xd4e8fa) },
      uOceanReflectColor: { value: new THREE.Color(0x1a6f87) },
      uSandBounceColor: { value: new THREE.Color(0xcfb28a) },
      uSunColor: { value: new THREE.Color(0xfff8e8) },
      uCloudLightColor: { value: new THREE.Color(0xffffff) },
      uCloudShadowColor: { value: new THREE.Color(0xa9c3db) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vLocalDir;
      void main() {
        vLocalDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uCloudTime;
      uniform vec3 uSunDir;
      uniform vec3 uZenithColor;
      uniform vec3 uMidSkyColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uOceanReflectColor;
      uniform vec3 uSandBounceColor;
      uniform vec3 uSunColor;
      uniform vec3 uCloudLightColor;
      uniform vec3 uCloudShadowColor;
      varying vec3 vLocalDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      float fbmCloud(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise2(p);
          p = p * 2.05 + vec2(13.7, 7.3);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vLocalDir);
        float h = dir.y;

        vec3 sky;
        if (h >= 0.0) {
          float horizonBase = max(1.0 - clamp(h, 0.0, 1.0), 0.0001);
          float horizonBlend = pow(horizonBase, 3.0);
          float midBlend = smoothstep(0.03, 0.48, h);
          sky = mix(uMidSkyColor, uZenithColor, midBlend);
          sky = mix(sky, uHorizonColor, horizonBlend);
        } else {
          float below = smoothstep(0.0, -0.35, h);
          vec3 groundTone = mix(uOceanReflectColor, uSandBounceColor, 0.45);
          sky = mix(uHorizonColor, groundTone, below);
        }

        vec3 sDir = normalize(uSunDir);
        float cosTheta = dot(dir, sDir);
        float sunDot = max(cosTheta, 0.0001);

        // Preetham / Hosek-Wilkie-style Rayleigh + Mie atmospheric scattering
        float opticalDepth = exp(-clamp(h, 0.0, 2.0) * 3.8);
        float rayleighPhase = 0.75 * (1.0 + cosTheta * cosTheta);
        float g = 0.78;
        float g2 = g * g;
        float denom = max(1.0 + g2 - 2.0 * g * cosTheta, 0.001);
        float miePhase = (1.0 - g2) / (4.0 * 3.14159265 * pow(denom, 1.5));

        vec3 rayleigh = mix(uZenithColor, uHorizonColor, opticalDepth) * (0.88 + 0.12 * rayleighPhase);
        vec3 mie = uSunColor * min(max(miePhase, 0.0) * 0.10, 1.1) * (0.25 + 0.45 * opticalDepth);

        if (h >= 0.0) {
          sky = mix(sky, rayleigh, 0.45) + mie * 0.28;
        }

        float sunHalo = pow(sunDot, 12.0) * 0.24 + pow(sunDot, 64.0) * 0.48;
        float sunDisc = smoothstep(0.9990, 0.99968, sunDot) * 2.8;
        vec3 finalColor = sky + uSunColor * (sunHalo + sunDisc);

        // Two layered drifting volumetric-style cloud decks (cirrus + cumulus)
        if (h > 0.015) {
          vec2 cloudUv = dir.xz / (h + 0.16) * 1.45;
          vec2 drift = vec2(uCloudTime * 0.012, uCloudTime * 0.005);

          // Lower cumulus layer
          float density = fbmCloud(cloudUv + drift);
          float detail = fbmCloud(cloudUv * 2.35 - drift * 1.4);
          float cloudShape = smoothstep(0.49, 0.79, density * 0.76 + detail * 0.28);

          float shadowSample = fbmCloud(cloudUv + drift + sDir.xz * 0.16);
          float sunLit = smoothstep(0.30, 0.76, 1.0 - shadowSample + sunDot * 0.28);

          vec3 cloudCol = mix(uCloudShadowColor, uCloudLightColor, sunLit);
          cloudCol += uSunColor * pow(sunDot, 6.0) * 0.32;

          float horizonFade = smoothstep(0.015, 0.22, h);
          finalColor = mix(finalColor, cloudCol, cloudShape * horizonFade * 0.85);

          // High wispy cirrus layer
          vec2 cirrusUv = dir.xz / (h + 0.28) * 2.4 + vec2(uCloudTime * 0.004, -uCloudTime * 0.002);
          float cirrus = smoothstep(0.60, 0.88, fbmCloud(cirrusUv * vec2(1.0, 2.2)));
          finalColor = mix(finalColor, uCloudLightColor, cirrus * horizonFade * 0.22);
        }

        // Subtle screen-space dithering eliminates gradient banding in sky dome
        float dither = (hash21(gl_FragCoord.xy) - 0.5) * (1.8 / 255.0);
        finalColor += dither;

        // Guard against any NaN/Inf propagating into HalfFloat render target / bloom
        vec3 safeColor = clamp(finalColor, vec3(0.0), vec3(20.0));
        if (!(safeColor.r >= 0.0)) safeColor.r = uHorizonColor.r;
        if (!(safeColor.g >= 0.0)) safeColor.g = uHorizonColor.g;
        if (!(safeColor.b >= 0.0)) safeColor.b = uHorizonColor.b;
        gl_FragColor = vec4(safeColor, 1.0);
      }
    `,
  });
}
