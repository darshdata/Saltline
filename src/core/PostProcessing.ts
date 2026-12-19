import * as THREE from 'three';

export interface GradePreset {
  lift: [number, number, number];
  gamma: [number, number, number];
  gain: [number, number, number];
  saturation: number;
  vignette: number;
}

export const STAGE_GRADE_PRESETS: readonly GradePreset[] = [
  // 0: alpine_lake (cool soft morning mist)
  {
    lift: [-0.015, 0.0, 0.025],
    gamma: [0.98, 1.0, 1.03],
    gain: [0.98, 1.01, 1.04],
    saturation: 1.04,
    vignette: 0.22,
  },
  // 1: alpine_forest (rich deep emerald shadows, dappled warmth)
  {
    lift: [-0.02, 0.005, -0.01],
    gamma: [0.99, 1.02, 0.98],
    gain: [1.02, 1.03, 0.96],
    saturation: 1.12,
    vignette: 0.25,
  },
  // 2: high_pass (crisp cool limestone, high clarity)
  {
    lift: [-0.01, 0.0, 0.015],
    gamma: [1.0, 1.0, 1.02],
    gain: [1.04, 1.03, 1.04],
    saturation: 0.98,
    vignette: 0.20,
  },
  // 3: vineyards (warm golden Tuscan sunlight)
  {
    lift: [0.01, 0.0, -0.015],
    gamma: [1.03, 1.0, 0.95],
    gain: [1.07, 1.02, 0.92],
    saturation: 1.14,
    vignette: 0.22,
  },
  // 4: coastal_cliff (vivid Mediterranean azure & sunlit limestone)
  {
    lift: [-0.01, 0.0, 0.01],
    gamma: [1.01, 1.01, 1.0],
    gain: [1.05, 1.02, 0.98],
    saturation: 1.15,
    vignette: 0.20,
  },
  // 5: coastal_town (warm cinematic Italian Riviera)
  {
    lift: [0.008, 0.002, 0.0],
    gamma: [1.02, 1.01, 0.99],
    gain: [1.06, 1.03, 0.97],
    saturation: 1.16,
    vignette: 0.22,
  },
];

/**
 * Lean post-processing shader:
 * - Per-stage lift/gamma/gain color grading + saturation + cheap vignette.
 * - Film grain, radial blur, heat haze, and rain droplet passes removed for locked 60 FPS.
 */
export const ColorGradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uLift: { value: new THREE.Vector3(0, 0, 0) },
    uGamma: { value: new THREE.Vector3(1, 1, 1) },
    uGain: { value: new THREE.Vector3(1, 1, 1) },
    uSaturation: { value: 1.08 },
    uVignette: { value: 0.22 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec3 uLift;
    uniform vec3 uGamma;
    uniform vec3 uGain;
    uniform float uSaturation;
    uniform float uVignette;
    varying vec2 vUv;

    void main() {
      vec3 color = texture2D(tDiffuse, vUv).rgb;

      // Lift / Gamma / Gain color grading
      color = max(color + uLift, vec3(0.0));
      color = pow(color, 1.0 / max(uGamma, vec3(0.1)));
      color *= uGain;

      // Saturation
      float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
      color = mix(vec3(luma), color, uSaturation);

      // Cheap soft vignette
      vec2 vPos = vUv - 0.5;
      float vig = 1.0 - dot(vPos, vPos) * 1.45 * uVignette;
      color *= clamp(vig, 0.4, 1.0);

      // NaN / Inf safeguard
      if (!(color.r >= 0.0)) color.r = 0.0;
      if (!(color.g >= 0.0)) color.g = 0.0;
      if (!(color.b >= 0.0)) color.b = 0.0;

      gl_FragColor = vec4(clamp(color, 0.0, 16.0), 1.0);
    }
  `,
};
