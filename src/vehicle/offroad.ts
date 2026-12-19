/**
 * Pure TypeScript off-road surface, slope, water & collision helpers (zero Three.js dependency).
 * Shared directly by `VehiclePhysics.ts` and `tests/offroad.test.ts`.
 */

export type OffroadSurfaceType =
  | 'asphalt'
  | 'painted'
  | 'gravel'
  | 'grass'
  | 'sand'
  | 'rock'
  | 'snow'
  | 'water';

export interface SurfaceProperties {
  grip: number;
  rollingResistance: number; // fraction of normal weight (asphalt ~0.015)
  rumble: number; // 0..1
}

export const SURFACE_PROPERTIES: Readonly<Record<OffroadSurfaceType, SurfaceProperties>> = {
  asphalt: { grip: 1.0, rollingResistance: 0.015, rumble: 0.0 },
  painted: { grip: 0.96, rollingResistance: 0.016, rumble: 0.02 },
  gravel: { grip: 0.65, rollingResistance: 0.045, rumble: 0.48 },
  grass: { grip: 0.55, rollingResistance: 0.068, rumble: 0.62 },
  sand: { grip: 0.45, rollingResistance: 0.098, rumble: 0.55 },
  rock: { grip: 0.72, rollingResistance: 0.036, rumble: 0.72 },
  snow: { grip: 0.35, rollingResistance: 0.082, rumble: 0.35 },
  water: { grip: 0.42, rollingResistance: 0.185, rumble: 0.30 },
};

export const MAX_CLIMB_SLOPE_DEG = 35;
export const SLIDE_BACK_SLOPE_DEG = 40;
export const SOLID_WALL_SLOPE_DEG = 60;
export const SHALLOW_WATER_MAX_M = 0.4;
export const OUT_OF_BOUNDS_RESET_SEC = 3.0;
export const STUCK_RESET_SEC = 5.0;
export const MAX_OFFROAD_FROM_ROAD_M = 310;

export function classifyOffroadSurface(
  absLateralOffset: number,
  roadHalfWidth: number,
  worldY: number,
  waterLevelY: number,
  normalY: number,
  stageId: number
): OffroadSurfaceType {
  if (absLateralOffset <= roadHalfWidth - 0.5) {
    return absLateralOffset < 0.25 ? 'painted' : 'asphalt';
  }
  if (absLateralOffset <= roadHalfWidth + 1.8) {
    return 'gravel';
  }
  if (stageId >= 5 && worldY < waterLevelY) {
    return 'water';
  }
  if (normalY < 0.80) {
    return 'rock';
  }
  if (stageId === 3 && worldY > 14) {
    return 'snow';
  }
  if (stageId >= 5 && worldY <= 6.5) {
    return 'sand';
  }
  return 'grass';
}

export function isWallSlope(normalY: number): boolean {
  return normalY < Math.cos((SOLID_WALL_SLOPE_DEG * Math.PI) / 180);
}
