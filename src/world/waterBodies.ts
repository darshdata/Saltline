/**
 * Data-driven water body definitions for SALTLINE (Passo Sera).
 * Defines exact water levels, sides, calmness & palettes for Stage 1 alpine lake
 * and Stages 5-6 Mediterranean coastal sea.
 */

export type WaterBodyType = 'lake' | 'sea';

export interface WaterBodyDef {
  id: string;
  name: string;
  type: WaterBodyType;
  startDistance: number;
  endDistance: number;
  waterLevelY: number;
  side: 'left' | 'right' | 'both';
  shoreOffsetM: number;
  waveScale: number;
  shallowColor: number;
  deepColor: number;
}

export const WATER_BODIES: readonly WaterBodyDef[] = [
  {
    id: 'lago_di_sera',
    name: 'Lago di Sera',
    type: 'lake',
    startDistance: 0,
    endDistance: 3500,
    waterLevelY: 635.5,
    side: 'left',
    shoreOffsetM: 22,
    waveScale: 0.14,
    shallowColor: 0x22b5b8,
    deepColor: 0x0b5f7a,
  },
  {
    id: 'mediterranean_sea',
    name: 'Mediterranean Sea',
    type: 'sea',
    startDistance: 18400,
    endDistance: 24000,
    waterLevelY: 0.0,
    side: 'left',
    shoreOffsetM: 28,
    waveScale: 1.0,
    shallowColor: 0x25c9cc,
    deepColor: 0x044b75,
  },
];

export function getWaterBodyAtDistance(distance: number): WaterBodyDef | null {
  for (let i = 0; i < WATER_BODIES.length; i++) {
    const wb = WATER_BODIES[i];
    if (distance >= wb.startDistance && distance <= wb.endDistance) return wb;
  }
  return null;
}

export function waterLevelAt(distance: number): number | null {
  const wb = getWaterBodyAtDistance(distance);
  return wb ? wb.waterLevelY : null;
}

export function isWaterAt(distance: number, worldY: number): boolean {
  const lvl = waterLevelAt(distance);
  return lvl !== null && worldY < lvl;
}
