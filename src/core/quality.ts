/**
 * Single fixed performance-first quality configuration for SALTLINE.
 * Edit values here by hand if you want to trade a bit of visual fidelity for speed.
 * There are intentionally no Low/Medium/High/Ultra runtime menus.
 */
export interface LeanQualityConfig {
  /** Maximum device pixel ratio (1.0 default, never exceed 1.25 on Retina). */
  pixelRatioCap: number;
  /** Dynamic render-resolution scaling bounds when frame time exceeds 17 ms for 1 s. */
  dynamicScaleEnabled: boolean;
  dynamicScaleMin: number;
  dynamicScaleStep: number;
  dynamicScaleDownMs: number;
  dynamicScaleUpMs: number;

  /** Shadows: single tight cascade following the car. */
  shadowMapSize: number;
  shadowCascades: number;
  shadowMaxFar: number;

  /** Post-processing: no SSAO/GTAO, no film grain, no radial blur. */
  bloomEnabled: boolean;
  bloomHalfRes: boolean;
  msaaSamples: number;

  /** Reflections: false = use static sky PMREM only (no per-frame CubeCamera). */
  cubeReflections: boolean;

  /** View distance, fog & prop density. */
  drawDistance: number;
  skyFarPlane: number;
  propDensity: number;
  maxAnisotropy: number;

  /** AI population & simulation range. */
  maxTraffic: number;
  maxPedestrians: number;
  aiSimDistance: number;
}

export const QUALITY: Readonly<LeanQualityConfig> = {
  pixelRatioCap: 1.0,
  dynamicScaleEnabled: true,
  dynamicScaleMin: 0.75,
  dynamicScaleStep: 0.05,
  dynamicScaleDownMs: 17.0,
  dynamicScaleUpMs: 13.5,

  shadowMapSize: 1024,
  shadowCascades: 1,
  shadowMaxFar: 60,

  bloomEnabled: false,
  bloomHalfRes: true,
  msaaSamples: 2,

  cubeReflections: false,

  drawDistance: 900,
  skyFarPlane: 2600,
  propDensity: 0.55,
  maxAnisotropy: 4,

  maxTraffic: 8,
  maxPedestrians: 10,
  aiSimDistance: 200,
};

/**
 * Hidden air quality / clarity knob:
 * 1.0 = crystal-clear mountain air (AQI 1, zero haze/dust, 8-15 km visibility)
 * 0.0 = noticeably hazy coastal atmosphere
 */
export const AIR_CLARITY = 1.0;
