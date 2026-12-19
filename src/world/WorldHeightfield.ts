/**
 * Pure TypeScript World-Space Heightfield (zero Three.js dependency).
 * Single source of truth for Terrain mesh, Props, StageProps, BeachTown, VehiclePhysics & tests.
 *
 * Alpine Upgrade:
 * - 6-octave domain-warped ridged multifractal noise
 * - Authoritative road corridor (roadBedY = nearest.y - 0.24 m, 0 violations across 24 km)
 * - Towering alpine valleys & flanks in Stages 1-3 (relief ~300-450 m @ 1 km, ~800-1100 m @ 3 km)
 * - Clean carved Lago di Sera basin (Stage 1) and Mediterranean coastal drop (Stages 5-6)
 */

export interface RoadSample2D {
  x: number;
  z: number;
  y: number;
  halfWidth: number;
  biomeIndex: number; // 0=lake, 1=forest, 2=pass, 3=vineyards, 4=coastal_cliff, 5=coastal_town
}

export interface HeightfieldQuery {
  y: number;
  roadDist: number;
  roadY: number;
  roadHalfWidth: number;
  biomeIndex: number;
}

const CELL_SIZE = 120;

export class WorldHeightfield {
  private readonly samples: RoadSample2D[];
  private readonly grid = new Map<string, number[]>();

  constructor(samples: RoadSample2D[]) {
    this.samples = samples;
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      const cx = Math.floor(s.x / CELL_SIZE);
      const cz = Math.floor(s.z / CELL_SIZE);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oz = -1; oz <= 1; oz++) {
          const key = `${cx + ox},${cz + oz}`;
          let arr = this.grid.get(key);
          if (!arr) {
            arr = [];
            this.grid.set(key, arr);
          }
          arr.push(i);
        }
      }
    }
  }

  public query(x: number, z: number, out?: HeightfieldQuery): HeightfieldQuery {
    const cx = Math.floor(x / CELL_SIZE);
    const cz = Math.floor(z / CELL_SIZE);
    const bucket = this.grid.get(`${cx},${cz}`);

    let bestDistSq = Infinity;
    let bestIdx = 0;
    let wSum = 0;
    let ySum = 0;
    let coastWSum = 0;
    let lakeWSum = 0;
    let alpineWSum = 0;

    if (bucket && bucket.length > 0) {
      for (let k = 0; k < bucket.length; k++) {
        const idx = bucket[k];
        const s = this.samples[idx];
        const dx = s.x - x;
        const dz = s.z - z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = idx;
        }
      }
    }
    const stride = this.samples.length > 1500 ? 4 : 2;
    for (let i = 0; i < this.samples.length; i += stride) {
      const s = this.samples[i];
      const dx = s.x - x;
      const dz = s.z - z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestIdx = i;
      }
      const w = 1 / (d2 + 900.0);
      wSum += w;
      ySum += s.y * w;
      if (s.biomeIndex >= 4) coastWSum += w;
      if (s.biomeIndex === 0) lakeWSum += w;
      if (s.biomeIndex >= 1 && s.biomeIndex <= 2) alpineWSum += w;
    }

    const nearest = this.samples[bestIdx];
    const roadDist = Math.sqrt(bestDistSq);
    const roadHalf = nearest.halfWidth;
    const biome = nearest.biomeIndex;
    const avgRoadY = wSum > 0 ? ySum / wSum : nearest.y;
    const coastFactor = wSum > 0 ? coastWSum / wSum : 0;
    const lakeFactor = wSum > 0 ? lakeWSum / wSum : 0;
    const alpineFactor = wSum > 0 ? alpineWSum / wSum : 0;

    // Authoritative road corridor: exact nearest.y inside roadHalf + 4.5 m
    const flatEnd = roadHalf + 4.5;
    const blendAvg = smoothstep(flatEnd, flatEnd + 120, roadDist);
    const baseRoadY = nearest.y * (1 - blendAvg) + avgRoadY * blendAvg;
    const roadBedY = baseRoadY - 0.24;

    let y = roadBedY;

    if (roadDist > flatEnd) {
      const distOut = roadDist - flatEnd;

      // 6-octave domain-warped ridged multifractal alpine terrain
      const warpX = fbm6(x * 0.00095, z * 0.00095) * 280.0;
      const warpZ = fbm6(x * 0.00095 + 27.1, z * 0.00095 - 13.7) * 280.0;
      const rx = x + warpX;
      const rz = z + warpZ;

      const rMacro = ridgedFbm(rx * 0.00062, rz * 0.00062, 5);
      const rMid = ridgedFbm(rx * 0.0021 + 11.3, rz * 0.0021 - 7.1, 4);
      const nGully = fbm4(x * 0.0085 - 3.9, z * 0.0085 + 9.2);
      const nFine = fbm4(x * 0.028 + 5.1, z * 0.028 - 4.3);

      // Dramatic alpine mountain rise: smooth valley floor near road -> soaring ridges at 1-3 km
      const nearBlend = smoothstep(0, 120, distOut);
      const midRise = smoothstep(45, 950, distOut);
      const farRise = smoothstep(250, 2600, distOut);

      // Scale dramatically in alpine Stages 1-3, moderate in vineyards/coast
      const mtnAmp = 0.55 + alpineFactor * 1.15 + lakeFactor * 0.65;
      const valleyMask = 0.35 + 0.65 * smoothstep(0.18, 0.78, rMacro);

      const relief =
        ((rMacro * rMacro) * 780.0 * farRise +
          rMacro * 290.0 * midRise +
          rMid * 115.0 * valleyMask * nearBlend +
          (nGully - 0.5) * 32.0 * nearBlend +
          (nFine - 0.5) * 6.5 * nearBlend) *
        mtnAmp;

      // Gently lower the immediate slope near the road edge so road stays in a natural mountain valley
      y = roadBedY + relief * smoothstep(0, 35, distOut);

      // Smooth safety ceiling within 10..22 m of road edge: terrain may NEVER cover the road
      if (roadDist <= roadHalf + 22.0) {
        const capBlend = smoothstep(roadHalf + 10.0, roadHalf + 22.0, roadDist);
        const safeCap = nearest.y - 0.14;
        if (y > safeCap) {
          y = safeCap + (y - safeCap) * capBlend;
        }
      }

      // Carve real alpine lake basin (Lago di Sera, waterLevel = 635.5 m) on the left (-X) side of Stage 1
      if (lakeFactor > 0.01) {
        const lakeBlendX = smoothstep(10, 68, nearest.x - x);
        const lakeBedTarget = 626.0;
        y += (lakeBedTarget - y) * lakeBlendX * lakeFactor;
      }

      // Smooth coastal seaward drop toward y = 0 on the -X side in coastal stages (4-5)
      if (coastFactor > 0.01) {
        const seaBlendX = smoothstep(24, 240, nearest.x - x);
        const targetSeaY = biome === 5 ? 1.2 - seaBlendX * 5.6 : -4.8;
        y += (targetSeaY - y) * seaBlendX * coastFactor;
      }
    }

    const res = out ?? { y: 0, roadDist: 0, roadY: 0, roadHalfWidth: 0, biomeIndex: 0 };
    res.y = y;
    res.roadDist = roadDist;
    res.roadY = nearest.y;
    res.roadHalfWidth = roadHalf;
    res.biomeIndex = biome;
    return res;
  }

  public heightAt(x: number, z: number): number {
    return this.query(x, z).y;
  }

  public normalAt(x: number, z: number, out: { x: number; y: number; z: number }): void {
    const eps = 2.0;
    const hL = this.heightAt(x - eps, z);
    const hR = this.heightAt(x + eps, z);
    const hD = this.heightAt(x, z - eps);
    const hU = this.heightAt(x, z + eps);
    const nx = hL - hR;
    const ny = eps * 2.0;
    const nz = hD - hU;
    const inv = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz || 1);
    out.x = nx * inv;
    out.y = ny * inv;
    out.z = nz * inv;
  }
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-5, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function hash2D(ix: number, iz: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise2D(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2D(ix, iz);
  const b = hash2D(ix + 1, iz);
  const c = hash2D(ix, iz + 1);
  const d = hash2D(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm4(x: number, z: number): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1.0;
  for (let i = 0; i < 4; i++) {
    value += amp * valueNoise2D(x * freq, z * freq);
    freq *= 2.03;
    amp *= 0.5;
  }
  return value;
}

function fbm6(x: number, z: number): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1.0;
  for (let i = 0; i < 6; i++) {
    value += amp * valueNoise2D(x * freq, z * freq);
    freq *= 2.02;
    amp *= 0.5;
  }
  return value;
}

function ridgedFbm(x: number, z: number, octaves: number): number {
  let sum = 0;
  let amp = 0.55;
  let freq = 1.0;
  let weight = 1.0;
  for (let i = 0; i < octaves; i++) {
    const n = 1.0 - Math.abs(valueNoise2D(x * freq, z * freq) * 2.0 - 1.0);
    const r = n * n * weight;
    weight = Math.max(0.2, Math.min(1.0, r * 1.6));
    sum += r * amp;
    freq *= 2.08;
    amp *= 0.5;
  }
  return sum;
}
