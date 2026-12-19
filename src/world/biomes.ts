import * as THREE from 'three';
import { RouteBiomeId, RouteBiomeWeights } from './HighwaySpline';

export interface BiomeGroundPalette {
  roadEdge: number;
  rock: number;
  crevice: number;
  foliage: number;
  accent: number;
  leftShore: number;
  leftSlope: number;
}

export interface BiomePropDensity {
  conifer: number;
  cypress: number;
  palm: number;
  bush: number;
  grass: number;
  outcrop: number;
  boulder: number;
  chalet: number;
  house: number;
  agave: number;
  boat: number;
  lamp: number;
  bollard: number;
  shaft: number;
}

export interface BiomeAmbientSound {
  windMult: number;
  surfMult: number;
  forestMult: number;
  birdChirp: number;
}

export interface BiomeConfig {
  id: RouteBiomeId;
  label: string;
  // Atmosphere
  fogColor: number;
  fogDensity: number;
  distantHazeColor: number; // Height-aware distant mountain blue-grey fade
  mistStrength: number;
  // Sky tint overrides (blended softly with live time-of-day sky)
  skyZenithTint: number;
  skyMidTint: number;
  skyHorizonTint: number;
  skyBlendStrength: number;
  // Sun & lighting nudge
  sunColorTint: number;
  sunIntensityMult: number;
  sunElevationBias: number; // Offset added to sunDir.y before normalizing
  hemiSkyTint: number;
  hemiGroundTint: number;
  exposureBias: number;
  // Terrain ground palette
  groundPalette: BiomeGroundPalette;
  // Prop densities (relative 0..1+ scale)
  propDensity: BiomePropDensity;
  // Ambient audio multipliers
  ambientSound: BiomeAmbientSound;
}

export const STAGE_BIOME_CONFIGS: Readonly<Record<RouteBiomeId, BiomeConfig>> = {
  alpine_lake: {
    id: 'alpine_lake',
    label: 'Lago di Sera',
    fogColor: 0xc8dce8,
    fogDensity: 0.00095,
    distantHazeColor: 0x90aec6,
    mistStrength: 0.72,
    skyZenithTint: 0x2f6ba3,
    skyMidTint: 0x86b7dc,
    skyHorizonTint: 0xdcebf5,
    skyBlendStrength: 0.35,
    sunColorTint: 0xeef5ff,
    sunIntensityMult: 0.92,
    sunElevationBias: -0.04,
    hemiSkyTint: 0xaad0ee,
    hemiGroundTint: 0x8fa39a,
    exposureBias: 0.02,
    groundPalette: {
      roadEdge: 0x9a9386,
      rock: 0x6f7478,
      crevice: 0x3b4046,
      foliage: 0x3f6340,
      accent: 0x7b9162,
      leftShore: 0x9c9689,
      leftSlope: 0x5c6d63,
    },
    propDensity: {
      conifer: 0.65,
      cypress: 0.0,
      palm: 0.0,
      bush: 0.45,
      grass: 0.7,
      outcrop: 0.35,
      boulder: 0.7,
      chalet: 0.75,
      house: 0.0,
      agave: 0.0,
      boat: 0.25,
      lamp: 0.35,
      bollard: 0.85,
      shaft: 0.15,
    },
    ambientSound: {
      windMult: 0.65,
      surfMult: 0.35,
      forestMult: 0.5,
      birdChirp: 0.7,
    },
  },

  alpine_forest: {
    id: 'alpine_forest',
    label: 'Bosco Alpino',
    fogColor: 0xaec6c4,
    fogDensity: 0.00112,
    distantHazeColor: 0x7d9ab0,
    mistStrength: 0.48,
    skyZenithTint: 0x205282,
    skyMidTint: 0x5c94bd,
    skyHorizonTint: 0xc2dad9,
    skyBlendStrength: 0.30,
    sunColorTint: 0xf4f8e8,
    sunIntensityMult: 0.90,
    sunElevationBias: 0.02,
    hemiSkyTint: 0x85b3a8,
    hemiGroundTint: 0x4b5e42,
    exposureBias: -0.02,
    groundPalette: {
      roadEdge: 0x6c6556,
      rock: 0x565d58,
      crevice: 0x2e3530,
      foliage: 0x264628,
      accent: 0x486936,
      leftShore: 0x4b5d46,
      leftSlope: 0x2f442d,
    },
    propDensity: {
      conifer: 1.45,
      cypress: 0.0,
      palm: 0.0,
      bush: 0.85,
      grass: 0.55,
      outcrop: 0.65,
      boulder: 0.75,
      chalet: 0.15,
      house: 0.0,
      agave: 0.0,
      boat: 0.0,
      lamp: 0.15,
      bollard: 0.95,
      shaft: 0.95,
    },
    ambientSound: {
      windMult: 0.95,
      surfMult: 0.0,
      forestMult: 1.0,
      birdChirp: 0.55,
    },
  },

  high_pass: {
    id: 'high_pass',
    label: 'Passo Sera',
    fogColor: 0xcad6e3,
    fogDensity: 0.00072,
    distantHazeColor: 0x8ea7c4,
    mistStrength: 0.25,
    skyZenithTint: 0x164a92,
    skyMidTint: 0x5f96d4,
    skyHorizonTint: 0xd4e2f0,
    skyBlendStrength: 0.38,
    sunColorTint: 0xffffff,
    sunIntensityMult: 1.08,
    sunElevationBias: 0.06,
    hemiSkyTint: 0xaad0fa,
    hemiGroundTint: 0x9aa2a8,
    exposureBias: -0.04,
    groundPalette: {
      roadEdge: 0x92918b,
      rock: 0x8f9296,
      crevice: 0x4d5157,
      foliage: 0x6c7356,
      accent: 0xe6ecf2, // High-altitude snow patches
      leftShore: 0x7e8185,
      leftSlope: 0x60656b,
    },
    propDensity: {
      conifer: 0.04,
      cypress: 0.0,
      palm: 0.0,
      bush: 0.12,
      grass: 0.25,
      outcrop: 1.35,
      boulder: 1.25,
      chalet: 0.0,
      house: 0.0,
      agave: 0.0,
      boat: 0.0,
      lamp: 0.0,
      bollard: 1.0,
      shaft: 0.0,
    },
    ambientSound: {
      windMult: 1.35,
      surfMult: 0.0,
      forestMult: 0.1,
      birdChirp: 0.05,
    },
  },

  vineyards: {
    id: 'vineyards',
    label: 'Val del Sole',
    fogColor: 0xe6c8a0,
    fogDensity: 0.00084,
    distantHazeColor: 0xa8b3c2,
    mistStrength: 0.18,
    skyZenithTint: 0x265d9c,
    skyMidTint: 0x82aacf,
    skyHorizonTint: 0xf2dbb8,
    skyBlendStrength: 0.34,
    sunColorTint: 0xffe4b8,
    sunIntensityMult: 1.04,
    sunElevationBias: -0.06,
    hemiSkyTint: 0xa8c8e0,
    hemiGroundTint: 0xb89668,
    exposureBias: 0.01,
    groundPalette: {
      roadEdge: 0xb3976e,
      rock: 0x99795a,
      crevice: 0x5c4632,
      foliage: 0x5f7438,
      accent: 0xb5954f,
      leftShore: 0x8a7d4a,
      leftSlope: 0x627337,
    },
    propDensity: {
      conifer: 0.08,
      cypress: 1.25,
      palm: 0.0,
      bush: 0.72,
      grass: 0.65,
      outcrop: 0.42,
      boulder: 0.48,
      chalet: 0.0,
      house: 1.1,
      agave: 0.08,
      boat: 0.0,
      lamp: 0.25,
      bollard: 0.65,
      shaft: 0.2,
    },
    ambientSound: {
      windMult: 0.75,
      surfMult: 0.0,
      forestMult: 0.35,
      birdChirp: 0.85,
    },
  },

  coastal_cliff: {
    id: 'coastal_cliff',
    label: 'Costiera',
    fogColor: 0xcbe0ee,
    fogDensity: 0.00078,
    distantHazeColor: 0x96b4cc,
    mistStrength: 0.22,
    skyZenithTint: 0x1a5fa8,
    skyMidTint: 0x6caae0,
    skyHorizonTint: 0xdcebf7,
    skyBlendStrength: 0.28,
    sunColorTint: 0xfff3de,
    sunIntensityMult: 1.05,
    sunElevationBias: -0.02,
    hemiSkyTint: 0x98caf2,
    hemiGroundTint: 0xcbb08c,
    exposureBias: 0.0,
    groundPalette: {
      roadEdge: 0xb8a384,
      rock: 0xa18f78,
      crevice: 0x5e5346,
      foliage: 0x4b6b3a,
      accent: 0xc4b08e,
      leftShore: 0xbfa987,
      leftSlope: 0x8d7e6c,
    },
    propDensity: {
      conifer: 0.55,
      cypress: 0.35,
      palm: 0.45,
      bush: 0.65,
      grass: 0.48,
      outcrop: 0.82,
      boulder: 0.78,
      chalet: 0.0,
      house: 0.15,
      agave: 1.0,
      boat: 0.2,
      lamp: 0.3,
      bollard: 0.25,
      shaft: 0.0,
    },
    ambientSound: {
      windMult: 1.0,
      surfMult: 0.85,
      forestMult: 0.2,
      birdChirp: 0.35,
    },
  },

  coastal_town: {
    id: 'coastal_town',
    label: 'Punta Stella',
    fogColor: 0xd7e3ea,
    fogDensity: 0.00066,
    distantHazeColor: 0x9fb8cf,
    mistStrength: 0.14,
    skyZenithTint: 0x1d68b2,
    skyMidTint: 0x70b2e6,
    skyHorizonTint: 0xe8eff5,
    skyBlendStrength: 0.25,
    sunColorTint: 0xfff0d9,
    sunIntensityMult: 1.04,
    sunElevationBias: -0.04,
    hemiSkyTint: 0x9bd0f7,
    hemiGroundTint: 0xd9bf9a,
    exposureBias: 0.02,
    groundPalette: {
      roadEdge: 0xcab99d,
      rock: 0xa6947c,
      crevice: 0x6b5c4b,
      foliage: 0x4b7438,
      accent: 0xe3cfad,
      leftShore: 0xddc39a,
      leftSlope: 0xc8b28e,
    },
    propDensity: {
      conifer: 0.1,
      cypress: 0.25,
      palm: 1.35,
      bush: 0.52,
      grass: 0.35,
      outcrop: 0.15,
      boulder: 0.35,
      chalet: 0.0,
      house: 1.35,
      agave: 0.35,
      boat: 1.25,
      lamp: 1.25,
      bollard: 0.45,
      shaft: 0.0,
    },
    ambientSound: {
      windMult: 0.65,
      surfMult: 0.95,
      forestMult: 0.05,
      birdChirp: 0.5,
    },
  },
};

export const STAGE_BIOME_LIST: readonly BiomeConfig[] = [
  STAGE_BIOME_CONFIGS.alpine_lake,
  STAGE_BIOME_CONFIGS.alpine_forest,
  STAGE_BIOME_CONFIGS.high_pass,
  STAGE_BIOME_CONFIGS.vineyards,
  STAGE_BIOME_CONFIGS.coastal_cliff,
  STAGE_BIOME_CONFIGS.coastal_town,
];

export interface BlendedBiomeState {
  fogColor: THREE.Color;
  fogDensity: number;
  distantHazeColor: THREE.Color;
  mistStrength: number;
  skyZenithTint: THREE.Color;
  skyMidTint: THREE.Color;
  skyHorizonTint: THREE.Color;
  skyBlendStrength: number;
  sunColorTint: THREE.Color;
  sunIntensityMult: number;
  sunElevationBias: number;
  hemiSkyTint: THREE.Color;
  hemiGroundTint: THREE.Color;
  exposureBias: number;
}

export function createBlendedBiomeState(): BlendedBiomeState {
  return {
    fogColor: new THREE.Color(0xc8dce8),
    fogDensity: 0.0009,
    distantHazeColor: new THREE.Color(0x90aec6),
    mistStrength: 0.4,
    skyZenithTint: new THREE.Color(0x2f6ba3),
    skyMidTint: new THREE.Color(0x86b7dc),
    skyHorizonTint: new THREE.Color(0xdcebf5),
    skyBlendStrength: 0.32,
    sunColorTint: new THREE.Color(0xffffff),
    sunIntensityMult: 1.0,
    sunElevationBias: 0,
    hemiSkyTint: new THREE.Color(0xaad0ee),
    hemiGroundTint: new THREE.Color(0x9a9a9a),
    exposureBias: 0,
  };
}

const scratchCol = new THREE.Color();

/**
 * Zero-allocation smooth blend across all 6 stage biome configs (~300m transitions).
 */
export function blendBiomeConfigs(weights: RouteBiomeWeights, out: BlendedBiomeState): void {
  out.fogColor.setRGB(0, 0, 0);
  out.distantHazeColor.setRGB(0, 0, 0);
  out.skyZenithTint.setRGB(0, 0, 0);
  out.skyMidTint.setRGB(0, 0, 0);
  out.skyHorizonTint.setRGB(0, 0, 0);
  out.sunColorTint.setRGB(0, 0, 0);
  out.hemiSkyTint.setRGB(0, 0, 0);
  out.hemiGroundTint.setRGB(0, 0, 0);

  out.fogDensity = 0;
  out.mistStrength = 0;
  out.skyBlendStrength = 0;
  out.sunIntensityMult = 0;
  out.sunElevationBias = 0;
  out.exposureBias = 0;

  let wSum = 0;
  for (let i = 0; i < 6; i++) {
    const w = weights[i];
    if (w <= 0.0001) continue;
    wSum += w;
    const cfg = STAGE_BIOME_LIST[i];

    scratchCol.setHex(cfg.fogColor);
    out.fogColor.r += scratchCol.r * w;
    out.fogColor.g += scratchCol.g * w;
    out.fogColor.b += scratchCol.b * w;

    scratchCol.setHex(cfg.distantHazeColor);
    out.distantHazeColor.r += scratchCol.r * w;
    out.distantHazeColor.g += scratchCol.g * w;
    out.distantHazeColor.b += scratchCol.b * w;

    scratchCol.setHex(cfg.skyZenithTint);
    out.skyZenithTint.r += scratchCol.r * w;
    out.skyZenithTint.g += scratchCol.g * w;
    out.skyZenithTint.b += scratchCol.b * w;

    scratchCol.setHex(cfg.skyMidTint);
    out.skyMidTint.r += scratchCol.r * w;
    out.skyMidTint.g += scratchCol.g * w;
    out.skyMidTint.b += scratchCol.b * w;

    scratchCol.setHex(cfg.skyHorizonTint);
    out.skyHorizonTint.r += scratchCol.r * w;
    out.skyHorizonTint.g += scratchCol.g * w;
    out.skyHorizonTint.b += scratchCol.b * w;

    scratchCol.setHex(cfg.sunColorTint);
    out.sunColorTint.r += scratchCol.r * w;
    out.sunColorTint.g += scratchCol.g * w;
    out.sunColorTint.b += scratchCol.b * w;

    scratchCol.setHex(cfg.hemiSkyTint);
    out.hemiSkyTint.r += scratchCol.r * w;
    out.hemiSkyTint.g += scratchCol.g * w;
    out.hemiSkyTint.b += scratchCol.b * w;

    scratchCol.setHex(cfg.hemiGroundTint);
    out.hemiGroundTint.r += scratchCol.r * w;
    out.hemiGroundTint.g += scratchCol.g * w;
    out.hemiGroundTint.b += scratchCol.b * w;

    out.fogDensity += cfg.fogDensity * w;
    out.mistStrength += cfg.mistStrength * w;
    out.skyBlendStrength += cfg.skyBlendStrength * w;
    out.sunIntensityMult += cfg.sunIntensityMult * w;
    out.sunElevationBias += cfg.sunElevationBias * w;
    out.exposureBias += cfg.exposureBias * w;
  }

  if (wSum > 0.0001 && Math.abs(wSum - 1) > 0.001) {
    const inv = 1 / wSum;
    out.fogColor.multiplyScalar(inv);
    out.distantHazeColor.multiplyScalar(inv);
    out.skyZenithTint.multiplyScalar(inv);
    out.skyMidTint.multiplyScalar(inv);
    out.skyHorizonTint.multiplyScalar(inv);
    out.sunColorTint.multiplyScalar(inv);
    out.hemiSkyTint.multiplyScalar(inv);
    out.hemiGroundTint.multiplyScalar(inv);
    out.fogDensity *= inv;
    out.mistStrength *= inv;
    out.skyBlendStrength *= inv;
    out.sunIntensityMult *= inv;
    out.sunElevationBias *= inv;
    out.exposureBias *= inv;
  }
}
