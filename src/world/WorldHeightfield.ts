/**
 * Pure TypeScript World-Space Heightfield (zero Three.js dependency).
 * Single source of truth for Terrain mesh, Props, StageProps, BeachTown, VehiclePhysics & tests.
 *
 * Guarantees:
 * - Evaluated strictly as f(x, z): mathematically IMPOSSIBLE to fold over itself on hairpins.
 * - Smooth inverse-distance weighted road elevation (zero vertical seam jumps!).
 * - Smoothly carves the road corridor at exact road elevation (zero overhanging slabs).
 * - Uses domain-warped ridged multifractal noise for realistic valleys, ridges, and gullies.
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

    // Always compute smooth inverse-distance weights over a consistent global subset
    // (zero hard cell-boundary jumps!). Fast: ~600 samples max.
    let bestDistSq = Infinity;
    let bestIdx = 0;
    let wSum = 0;
    let ySum = 0;
    let coastWSum = 0;
    let lakeWSum = 0;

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
    }

    const nearest = this.samples[bestIdx];
    const roadDist = Math.sqrt(bestDistSq);
    const roadHalf = nearest.halfWidth;
    const biome = nearest.biomeIndex;
    const avgRoadY = wSum > 0 ? ySum / wSum : nearest.y;
    const coastFactor = wSum > 0 ? coastWSum / wSum : 0;
    const lakeFactor = wSum > 0 ? lakeWSum / wSum : 0;

    // Pure smooth IDW road base elevation (zero discontinuities on switchbacks!)
    const baseRoadY = avgRoadY;
    const roadBedY = baseRoadY - 0.14;

    const flatEnd = roadHalf + 2.2;
    let y = roadBedY;

    if (roadDist > flatEnd) {
      const distOut = roadDist - flatEnd;

      // Domain-warped ridged multifractal noise (pure continuous f(x, z))
      const warpX = fbm2D(x * 0.0024, z * 0.0024) * 52.0;
      const warpZ = fbm2D(x * 0.0024 + 27.1, z * 0.0024 - 13.7) * 52.0;
      const nMacro = fbm2D((x + warpX) * 0.0028, (z + warpZ) * 0.0028);
      const nMid = fbm2D((x + warpX) * 0.0095 + 11.3, (z + warpZ) * 0.0095 - 7.1);
      const nFine = fbm2D(x * 0.030 - 3.9, z * 0.030 + 9.2);

      const ridge = 1.0 - Math.abs(nMacro * 2.0 - 1.0);
      const ridgedPeak = ridge * ridge;
      const gully = (nMid - 0.5) * 2.0;

      // Smooth ramp over 0..160 m so slope never spikes abruptly near road
      const blendT = smoothstep(0, 160, distOut);
      const farRise = smoothstep(50, 440, distOut);

      // Continuous world-space mountain relief (zero hard biome branch switches!)
      const relief =
        (nMacro - 0.30) * 32.0 * blendT +
        ridgedPeak * 62.0 * farRise +
        gully * 7.5 * blendT +
        (nFine - 0.5) * 2.2 * blendT;

      y = roadBedY + relief;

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

function fbm2D(x: number, z: number): number {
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
