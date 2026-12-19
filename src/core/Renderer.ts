import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { CSM } from 'three/examples/jsm/csm/CSM.js';
import { ColorGradeShader, STAGE_GRADE_PRESETS } from './PostProcessing';
import { QUALITY } from './quality';

export interface RendererOptions {
  container: HTMLElement;
}

/**
 * Single lean performance-first rendering pipeline for SALTLINE:
 * - Driven exclusively by `src/core/quality.ts` (no Low/Med/High/Ultra menus).
 * - Pixel ratio capped at 1.0 with dynamic render resolution scaling (1.0 -> 0.75).
 * - Single-cascade 1024px CSM shadow map with tight 60 m frustum following the car.
 * - Zero GTAO/SSAO, zero film grain, zero radial blur.
 * - Optional single half-res UnrealBloomPass (off by default).
 * - ColorGrade + OutputPass for clean ACES tone mapping and subtle vignette.
 */
export class Renderer {
  public readonly webgl: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly sunLight: THREE.DirectionalLight;
  public readonly csm: CSM;

  private readonly container: HTMLElement;
  private readonly composer: EffectComposer;
  private readonly renderPass: RenderPass;
  private readonly bloomPass: UnrealBloomPass | null;
  private readonly gradePass: ShaderPass;
  private readonly outputPass: OutputPass;

  private postProcessingEnabled = true;
  private dynamicScale = 1.0;
  private slowTimer = 0;
  private fastTimer = 0;
  private bloomEnabled = QUALITY.bloomEnabled;

  private readonly sunDir = new THREE.Vector3(0.46, 0.68, -0.57).normalize();
  private readonly sunOffset = new THREE.Vector3(52, 22, -48);
  private readonly handleResizeBound: () => void;

  constructor(options: RendererOptions) {
    this.container = options.container;

    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    const pixelRatio = this.getEffectivePixelRatio();

    this.webgl = new THREE.WebGLRenderer({
      antialias: QUALITY.msaaSamples > 0,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.webgl.setPixelRatio(pixelRatio);
    this.webgl.setSize(width, height);
    this.webgl.outputColorSpace = THREE.SRGBColorSpace;
    this.webgl.toneMapping = THREE.ACESFilmicToneMapping;
    this.webgl.toneMappingExposure = 1.02;
    this.webgl.shadowMap.enabled = true;
    this.webgl.shadowMap.type = THREE.PCFSoftShadowMap;
    this.container.appendChild(this.webgl.domElement);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0xdceeff, 0.00018);

    this.camera = new THREE.PerspectiveCamera(
      58,
      width / height,
      0.3,
      Math.max(QUALITY.drawDistance, QUALITY.skyFarPlane, 9200)
    );
    this.camera.position.set(0, 2.5, 7.0);

    // Master sunLight carrier for SkyAndLighting color/intensity (shadows driven by single CSM cascade)
    this.sunLight = new THREE.DirectionalLight(0xfff5e4, 2.85);
    this.sunLight.castShadow = false;
    this.scene.add(this.sunLight);

    // Single tight shadow cascade (~60 m) centered around the car
    this.csm = new CSM({
      maxFar: QUALITY.shadowMaxFar,
      cascades: QUALITY.shadowCascades,
      mode: 'practical',
      parent: this.scene,
      shadowMapSize: QUALITY.shadowMapSize,
      lightDirection: this.sunDir.clone().negate(),
      camera: this.camera,
      lightIntensity: 2.85,
      shadowBias: -0.00035,
    });
    this.csm.fade = false;
    for (const light of this.csm.lights) {
      light.shadow.normalBias = 0.03;
    }

    // Lean EffectComposer with light MSAA
    const renderTarget = new THREE.WebGLRenderTarget(
      Math.max(1, Math.floor(width * pixelRatio)),
      Math.max(1, Math.floor(height * pixelRatio)),
      {
        type: THREE.HalfFloatType,
        samples: QUALITY.msaaSamples,
      }
    );
    this.composer = new EffectComposer(this.webgl, renderTarget);
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);

    this.renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderPass);

    if (QUALITY.bloomEnabled) {
      const bw = Math.max(1, Math.floor(width * (QUALITY.bloomHalfRes ? 0.5 : pixelRatio)));
      const bh = Math.max(1, Math.floor(height * (QUALITY.bloomHalfRes ? 0.5 : pixelRatio)));
      this.bloomPass = new UnrealBloomPass(new THREE.Vector2(bw, bh), 0.18, 0.32, 0.92);
      this.bloomPass.enabled = true;
      this.composer.addPass(this.bloomPass);
    } else {
      this.bloomPass = null;
    }

    this.gradePass = new ShaderPass(ColorGradeShader);
    this.outputPass = new OutputPass();
    this.composer.addPass(this.gradePass);
    this.composer.addPass(this.outputPass);

    this.handleResizeBound = this.onResize.bind(this);
    window.addEventListener('resize', this.handleResizeBound);
  }

  /** Precompile scene shaders during loading to avoid mid-drive hitches. */
  public precompile(): void {
    try {
      this.webgl.compile(this.scene, this.camera);
    } catch {
      // Ignore WebGL compile edge cases on unsupported drivers
    }
  }

  public getDynamicScale(): number {
    return this.dynamicScale;
  }

  public setBloomEnabled(enabled: boolean): void {
    this.bloomEnabled = enabled;
    if (this.bloomPass) {
      this.bloomPass.enabled = enabled;
    }
  }

  public isBloomEnabled(): boolean {
    return this.bloomEnabled && this.bloomPass !== null;
  }

  public setSunDirection(dir: THREE.Vector3): void {
    this.sunDir.copy(dir).normalize();
    this.sunOffset.copy(this.sunDir).multiplyScalar(75);
    this.csm.lightDirection.copy(this.sunDir).negate();
  }

  public focusShadowsOn(targetPos: THREE.Vector3): void {
    this.sunLight.target.position.copy(targetPos);
    this.sunLight.position.copy(targetPos).add(this.sunOffset);

    const intensityShare = this.sunLight.intensity / Math.max(1, this.csm.lights.length);
    for (let i = 0; i < this.csm.lights.length; i++) {
      const l = this.csm.lights[i];
      l.color.copy(this.sunLight.color);
      l.intensity = intensityShare * 1.1;
    }
    this.csm.update();
  }

  /**
   * Zero-allocation update for per-stage color grading + dynamic render-resolution scaling.
   */
  public updatePostFX(
    _elapsedSeconds: number,
    frameDt: number,
    _speedKmh: number,
    routeBiomeWeights: [number, number, number, number, number, number],
    _rainAmount: number
  ): void {
    const u = this.gradePass.uniforms;

    let liftX = 0, liftY = 0, liftZ = 0;
    let gamX = 0, gamY = 0, gamZ = 0;
    let gainX = 0, gainY = 0, gainZ = 0;
    let sat = 0, vig = 0;

    for (let i = 0; i < 6; i++) {
      const w = routeBiomeWeights[i];
      if (w <= 0.0001) continue;
      const p = STAGE_GRADE_PRESETS[i];
      liftX += p.lift[0] * w;
      liftY += p.lift[1] * w;
      liftZ += p.lift[2] * w;
      gamX += p.gamma[0] * w;
      gamY += p.gamma[1] * w;
      gamZ += p.gamma[2] * w;
      gainX += p.gain[0] * w;
      gainY += p.gain[1] * w;
      gainZ += p.gain[2] * w;
      sat += p.saturation * w;
      vig += p.vignette * w;
    }

    u.uLift.value.set(liftX, liftY, liftZ);
    u.uGamma.value.set(gamX, gamY, gamZ);
    u.uGain.value.set(gainX, gainY, gainZ);
    u.uSaturation.value = sat;
    u.uVignette.value = vig;

    // Dynamic render-resolution scaling: step down 5% if > 17 ms for 1 s, back up when steady
    if (QUALITY.dynamicScaleEnabled && frameDt > 0 && frameDt < 0.25) {
      const ms = frameDt * 1000;
      if (ms > QUALITY.dynamicScaleDownMs) {
        this.slowTimer += frameDt;
        this.fastTimer = 0;
        if (this.slowTimer >= 1.0 && this.dynamicScale > QUALITY.dynamicScaleMin) {
          this.slowTimer = 0;
          this.dynamicScale = Math.max(
            QUALITY.dynamicScaleMin,
            Math.round((this.dynamicScale - QUALITY.dynamicScaleStep) * 100) / 100
          );
          this.onResize();
        }
      } else if (ms < QUALITY.dynamicScaleUpMs) {
        this.fastTimer += frameDt;
        this.slowTimer = 0;
        if (this.fastTimer >= 2.0 && this.dynamicScale < 1.0) {
          this.fastTimer = 0;
          this.dynamicScale = Math.min(
            1.0,
            Math.round((this.dynamicScale + QUALITY.dynamicScaleStep) * 100) / 100
          );
          this.onResize();
        }
      } else {
        this.slowTimer = 0;
        this.fastTimer = 0;
      }
    }
  }

  public setPostProcessingEnabled(enabled: boolean): void {
    this.postProcessingEnabled = enabled;
  }

  public render(): void {
    this.webgl.setScissorTest(false);
    if (this.postProcessingEnabled) {
      this.composer.render();
    } else {
      this.webgl.setRenderTarget(null);
      this.webgl.render(this.scene, this.camera);
    }
  }

  public getRenderStats(): { calls: number; triangles: number; geometries: number; textures: number } {
    return {
      calls: this.webgl.info.render.calls,
      triangles: this.webgl.info.render.triangles,
      geometries: this.webgl.info.memory.geometries,
      textures: this.webgl.info.memory.textures,
    };
  }

  public onResize(): void {
    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    const pixelRatio = this.getEffectivePixelRatio();

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();

    this.webgl.setPixelRatio(pixelRatio);
    this.webgl.setSize(width, height);

    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);
  }

  public dispose(): void {
    window.removeEventListener('resize', this.handleResizeBound);

    this.csm.remove();
    this.csm.dispose();
    this.bloomPass?.dispose();
    this.outputPass.dispose();
    this.composer.dispose();
    this.webgl.dispose();

    if (this.webgl.domElement.parentElement === this.container) {
      this.container.removeChild(this.webgl.domElement);
    }
  }

  private getEffectivePixelRatio(): number {
    const base = Math.min(window.devicePixelRatio || 1, QUALITY.pixelRatioCap);
    return Math.max(0.5, base * this.dynamicScale);
  }
}
