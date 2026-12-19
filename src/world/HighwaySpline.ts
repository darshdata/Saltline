import * as THREE from 'three';
import {
  getStageAt,
  isInTunnel,
  LAKE_WATER_Y,
  PASSO_SERA_CONTROL_POINTS,
  PASSO_SERA_STAGES,
  ROUTE_BIOME_INDEX,
  ROUTE_LENGTH,
  RouteBiomeId,
  RouteStage,
  StageId,
  TUNNEL_END,
  TUNNEL_START,
} from './route';

export {
  getStageAt,
  isInTunnel,
  LAKE_WATER_Y,
  PASSO_SERA_STAGES,
  ROUTE_LENGTH,
  TUNNEL_END,
  TUNNEL_START,
};
export type { RouteBiomeId, RouteStage, StageId };

export const CHUNK_LENGTH = 250;
export const CHUNK_SUBDIVISIONS = 50;
export const CHUNK_DS = CHUNK_LENGTH / CHUNK_SUBDIVISIONS; // 5m per sample
export const TOTAL_CHUNKS = ROUTE_LENGTH / CHUNK_LENGTH; // 96 chunks covering [0, 24000]
export const MAX_CHUNK_INDEX = TOTAL_CHUNKS - 1; // 95
export const BIOME_LENGTH = 4000;

export type BiomeId = 0 | 1 | 2 | 3;

export const BIOME_NAMES: readonly string[] = [
  'COASTAL & LAKESIDE',
  'ALPINE MOUNTAIN',
  'HIGH PASS & VINEYARDS',
  'COASTAL CLIFFS',
];

export type RouteBiomeWeights = [number, number, number, number, number, number];

export interface SplineSample {
  position: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3; // +right = Inland/Right side of road; -right = Lake/Sea/Drop-off side
  normal: THREE.Vector3;
  bankAngle: number;
  distance: number;
  curvature: number;
  gradient: number; // dy / ds (e.g. -0.09 = -9% downhill)
  roadHalfWidth: number;
  stageId: StageId;
  routeBiome: RouteBiomeId;
  routeBiomeWeights: RouteBiomeWeights;
  biomeWeights: [number, number, number, number];
  inTunnel: boolean;
}

export interface ClosestRoadPoint {
  distance: number;
  lateralOffset: number; // negative = left (lake/sea), positive = right (mountain/inland)
  roadHalfWidth: number;
  position: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  normal: THREE.Vector3;
  curvature: number;
  gradient: number;
  stageId: StageId;
  routeBiome: RouteBiomeId;
  routeBiomeWeights: RouteBiomeWeights;
  biomeWeights: [number, number, number, number];
  inTunnel: boolean;
}

export type RoadBumpKind = 'pothole' | 'patch' | 'joint';

export interface RoadBumpFeature {
  kind: RoadBumpKind;
  distance: number;
  lateralOffset: number;
  radiusX: number;
  radiusZ: number;
  amplitude: number;
}

export interface SplineChunk {
  index: number;
  startDistance: number;
  endDistance: number;
  samples: SplineSample[];
  bumps: RoadBumpFeature[];
}

const TOTAL_SAMPLES = TOTAL_CHUNKS * CHUNK_SUBDIVISIONS; // 4800 intervals -> 4801 samples

/**
 * Authored 24 km Passo Sera mountain-to-coast spline.
 * Uses a centripetal Catmull-Rom curve over PASSO_SERA_CONTROL_POINTS normalized
 * to exact arc length [0, 24000] meters, exposed via 250m chunks [0..95] for
 * seamless streaming with RoadMesh, Terrain, Props, Traffic, Pedestrians, and Physics.
 */
export class HighwaySpline {
  private readonly chunks = new Map<number, SplineChunk>();
  private readonly allSamples: SplineSample[] = [];
  private readonly worldUp = new THREE.Vector3(0, 1, 0);
  private readonly scratchDiff = new THREE.Vector3();

  constructor() {
    this.bakeRouteSamples();
    this.ensureChunksAround(0, 0, 8);
  }

  public static createQueryResult(): ClosestRoadPoint {
    return {
      distance: 0,
      lateralOffset: 0,
      roadHalfWidth: 7.4,
      position: new THREE.Vector3(),
      tangent: new THREE.Vector3(0, 0, -1),
      right: new THREE.Vector3(1, 0, 0),
      normal: new THREE.Vector3(0, 1, 0),
      curvature: 0,
      gradient: 0,
      stageId: 1,
      routeBiome: 'alpine_lake',
      routeBiomeWeights: [1, 0, 0, 0, 0, 0],
      biomeWeights: [1, 0, 0, 0],
      inTunnel: false,
    };
  }

  /**
   * Builds missing chunks in [centerIndex - behind, centerIndex + ahead],
   * strictly clamped to [0, MAX_CHUNK_INDEX], pruning outside a 1-chunk hysteresis buffer.
   */
  public ensureChunksAround(centerIndex: number, behind = 3, ahead = 8): void {
    const clampedCenter = THREE.MathUtils.clamp(centerIndex, 0, MAX_CHUNK_INDEX);
    const minBuild = Math.max(0, clampedCenter - behind);
    const maxBuild = Math.min(MAX_CHUNK_INDEX, clampedCenter + ahead);
    const minKeep = Math.max(0, minBuild - 1);
    const maxKeep = Math.min(MAX_CHUNK_INDEX, maxBuild + 1);

    for (let idx = minBuild; idx <= maxBuild; idx++) {
      if (!this.chunks.has(idx)) {
        this.chunks.set(idx, this.buildChunk(idx));
      }
    }

    for (const key of this.chunks.keys()) {
      if (key < minKeep || key > maxKeep) {
        this.chunks.delete(key);
      }
    }
  }

  public getChunk(chunkIndex: number): SplineChunk {
    const clamped = THREE.MathUtils.clamp(chunkIndex, 0, MAX_CHUNK_INDEX);
    let chunk = this.chunks.get(clamped);
    if (!chunk) {
      chunk = this.buildChunk(clamped);
      this.chunks.set(clamped, chunk);
    }
    return chunk;
  }

  public hasChunk(chunkIndex: number): boolean {
    return this.chunks.has(chunkIndex);
  }

  public getStartSample(): SplineSample {
    return this.allSamples[0];
  }

  public getEndSample(): SplineSample {
    return this.allSamples[TOTAL_SAMPLES];
  }

  /**
   * O(1) arc-length interpolation clamped strictly to [0, ROUTE_LENGTH].
   */
  public sampleAtDistance(
    distance: number,
    outPos: THREE.Vector3,
    outTangent: THREE.Vector3,
    outRight: THREE.Vector3,
    outNormal: THREE.Vector3
  ): SplineSample {
    const d = THREE.MathUtils.clamp(distance, 0, ROUTE_LENGTH);
    const exactIdx = (d / ROUTE_LENGTH) * TOTAL_SAMPLES;
    const i0 = Math.min(TOTAL_SAMPLES - 1, Math.floor(exactIdx));
    const i1 = i0 + 1;
    const t = exactIdx - i0;

    const s0 = this.allSamples[i0];
    const s1 = this.allSamples[i1];

    outPos.lerpVectors(s0.position, s1.position, t);
    outTangent.lerpVectors(s0.tangent, s1.tangent, t).normalize();
    outRight.lerpVectors(s0.right, s1.right, t).normalize();
    outNormal.lerpVectors(s0.normal, s1.normal, t).normalize();
    return s0;
  }

  public sampleSurfaceBump(distance: number, lateralOffset: number): number {
    const d = THREE.MathUtils.clamp(distance, 0, ROUTE_LENGTH);
    if (d < 22 || d > ROUTE_LENGTH - 400 || isInTunnel(d)) return 0;

    const chunkIdx = THREE.MathUtils.clamp(Math.floor(d / CHUNK_LENGTH), 0, MAX_CHUNK_INDEX);
    const chunk = this.chunks.get(chunkIdx);
    if (!chunk) return 0;

    const stage = getStageAt(d);
    const roughScale =
      stage.biome === 'alpine_lake'
        ? 0.004
        : stage.biome === 'alpine_forest'
          ? 0.011
          : stage.biome === 'high_pass'
            ? 0.012
            : stage.biome === 'vineyards'
              ? 0.009
              : stage.biome === 'coastal_cliff'
                ? 0.010
                : 0.003;

    let bumpY =
      (Math.sin(d * 0.42) * 0.5 + Math.cos(d * 1.15 + lateralOffset * 0.6) * 0.5) * roughScale;

    for (let i = 0; i < chunk.bumps.length; i++) {
      const f = chunk.bumps[i];
      const dz = Math.abs(d - f.distance);
      if (dz > f.radiusZ) continue;

      const dx = Math.abs(lateralOffset - f.lateralOffset);
      if (dx > f.radiusX) continue;

      const nx = dx / f.radiusX;
      const nz = dz / f.radiusZ;
      const rSq = nx * nx + nz * nz;
      if (rSq < 1) {
        const profile = (1 - rSq) * (1 - rSq);
        bumpY += f.amplitude * profile;
      }
    }

    return bumpY;
  }

  public findClosestPoint(
    worldPos: THREE.Vector3,
    hintDistance: number,
    out: ClosestRoadPoint
  ): ClosestRoadPoint {
    const clampedHint = THREE.MathUtils.clamp(hintDistance, 0, ROUTE_LENGTH);
    const hintIdx = Math.round((clampedHint / ROUTE_LENGTH) * TOTAL_SAMPLES);

    let bestIdx = THREE.MathUtils.clamp(hintIdx, 0, TOTAL_SAMPLES);
    let bestDistSq = Infinity;

    // Local search window around hint (±80 samples = ±400m) prevents jumping onto adjacent hairpin legs
    const winStart = Math.max(0, hintIdx - 80);
    const winEnd = Math.min(TOTAL_SAMPLES, hintIdx + 80);
    for (let i = winStart; i <= winEnd; i++) {
      const s = this.allSamples[i];
      const dx = worldPos.x - s.position.x;
      const dy = worldPos.y - s.position.y;
      const dz = worldPos.z - s.position.z;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = i;
      }
    }

    // Fallback full-route scan only if far off-hint
    if (bestDistSq > 4500) {
      for (let i = 0; i <= TOTAL_SAMPLES; i++) {
        const s = this.allSamples[i];
        const dx = worldPos.x - s.position.x;
        const dy = worldPos.y - s.position.y;
        const dz = worldPos.z - s.position.z;
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = i;
        }
      }
    }

    const s = this.allSamples[bestIdx];
    this.scratchDiff.subVectors(worldPos, s.position);

    const tangentProj = this.scratchDiff.dot(s.tangent);
    let neighbor = s;
    if (tangentProj >= 0 && bestIdx < TOTAL_SAMPLES) {
      neighbor = this.allSamples[bestIdx + 1];
    } else if (tangentProj < 0 && bestIdx > 0) {
      neighbor = this.allSamples[bestIdx - 1];
    }

    const frac = THREE.MathUtils.clamp(Math.abs(tangentProj) / CHUNK_DS, 0, 1);

    out.position.lerpVectors(s.position, neighbor.position, frac);
    out.tangent.lerpVectors(s.tangent, neighbor.tangent, frac).normalize();
    out.right.lerpVectors(s.right, neighbor.right, frac).normalize();
    out.normal.lerpVectors(s.normal, neighbor.normal, frac).normalize();
    out.curvature = THREE.MathUtils.lerp(s.curvature, neighbor.curvature, frac);
    out.gradient = THREE.MathUtils.lerp(s.gradient, neighbor.gradient, frac);
    out.roadHalfWidth = THREE.MathUtils.lerp(s.roadHalfWidth, neighbor.roadHalfWidth, frac);
    out.stageId = s.stageId;
    out.routeBiome = s.routeBiome;
    out.inTunnel = s.inTunnel;

    for (let k = 0; k < 6; k++) {
      out.routeBiomeWeights[k] = THREE.MathUtils.lerp(
        s.routeBiomeWeights[k],
        neighbor.routeBiomeWeights[k],
        frac
      );
    }
    for (let k = 0; k < 4; k++) {
      out.biomeWeights[k] = THREE.MathUtils.lerp(s.biomeWeights[k], neighbor.biomeWeights[k], frac);
    }

    out.distance = THREE.MathUtils.clamp(
      tangentProj >= 0 ? s.distance + frac * CHUNK_DS : s.distance - frac * CHUNK_DS,
      0,
      ROUTE_LENGTH
    );

    this.scratchDiff.subVectors(worldPos, out.position);
    out.lateralOffset = this.scratchDiff.dot(out.right);

    return out;
  }

  private bakeRouteSamples(): void {
    const cps = PASSO_SERA_CONTROL_POINTS;

    // Iteratively scale (x, z) uniformly so true centripetal Catmull-Rom arc length === ROUTE_LENGTH
    let horizScale = 1.0;
    let curve = buildCentripetalCurve(cps, horizScale);
    for (let iter = 0; iter < 3; iter++) {
      const len = curve.getLength();
      if (len > 100) {
        horizScale *= ROUTE_LENGTH / len;
        curve = buildCentripetalCurve(cps, horizScale);
      }
    }

    // Build scalar control-point attribute lookup along arc length u ∈ [0, 1]
    const cpCount = cps.length;
    const cpArcU: number[] = [0];
    let accumLen = 0;
    for (let i = 1; i < cpCount; i++) {
      const dx = (cps[i].x - cps[i - 1].x) * horizScale;
      const dz = (cps[i].z - cps[i - 1].z) * horizScale;
      const dy = cps[i].elevation - cps[i - 1].elevation;
      accumLen += Math.hypot(dx, dy, dz);
      cpArcU.push(accumLen);
    }
    for (let i = 0; i < cpCount; i++) {
      cpArcU[i] = accumLen > 0 ? cpArcU[i] / accumLen : 0;
    }

    const rawPositions: THREE.Vector3[] = [];
    for (let i = 0; i <= TOTAL_SAMPLES; i++) {
      const u = i / TOTAL_SAMPLES;
      rawPositions.push(curve.getPointAt(u));
    }

    for (let i = 0; i <= TOTAL_SAMPLES; i++) {
      const dist = i * CHUNK_DS;
      const u = i / TOTAL_SAMPLES;
      const pos = rawPositions[i];

      const pPrev = rawPositions[Math.max(0, i - 1)];
      const pNext = rawPositions[Math.min(TOTAL_SAMPLES, i + 1)];
      const tangent = new THREE.Vector3().subVectors(pNext, pPrev).normalize();

      // Curvature (signed yaw change per meter, positive = curving right)
      const pA = rawPositions[Math.max(0, i - 3)];
      const pB = rawPositions[Math.min(TOTAL_SAMPLES, i + 3)];
      const hPrev = Math.atan2(- (pos.x - pA.x), -(pos.z - pA.z));
      const hNext = Math.atan2(-(pB.x - pos.x), -(pB.z - pos.z));
      let dh = hNext - hPrev;
      while (dh > Math.PI) dh -= Math.PI * 2;
      while (dh < -Math.PI) dh += Math.PI * 2;
      const segSpan = Math.max(CHUNK_DS, (Math.min(TOTAL_SAMPLES, i + 3) - Math.max(0, i - 3)) * CHUNK_DS * 0.5);
      const curvature = dh / segSpan;

      // Longitudinal gradient (dy / horizontal ds)
      const dy = pNext.y - pPrev.y;
      const dHoriz = Math.max(0.1, Math.hypot(pNext.x - pPrev.x, pNext.z - pPrev.z));
      const gradient = dy / dHoriz;

      // Interpolate authored bank & roadHalfWidth from control points
      const { bank, roadHalfWidth } = interpolateControlAttrs(cps, cpArcU, u);

      const flatRight = new THREE.Vector3().crossVectors(tangent, this.worldUp).normalize();
      const flatUp = new THREE.Vector3().crossVectors(flatRight, tangent).normalize();

      // Combine authored bank with gentle dynamic blend clamped tightly for realism
      const bankAngle = THREE.MathUtils.clamp(bank, -0.09, 0.09);
      const right = flatRight
        .clone()
        .multiplyScalar(Math.cos(bankAngle))
        .addScaledVector(flatUp, Math.sin(bankAngle))
        .normalize();
      const normal = new THREE.Vector3().crossVectors(right, tangent).normalize();

      const stage = getStageAt(dist);
      const routeBiomeWeights = computeRouteBiomeWeights(dist);
      const biomeWeights = mapRouteToLegacyWeights(routeBiomeWeights);

      this.allSamples.push({
        position: pos,
        tangent,
        right,
        normal,
        bankAngle,
        distance: dist,
        curvature,
        gradient,
        roadHalfWidth,
        stageId: stage.id,
        routeBiome: stage.biome,
        routeBiomeWeights,
        biomeWeights,
        inTunnel: isInTunnel(dist),
      });
    }
  }

  private buildChunk(chunkIndex: number): SplineChunk {
    const startSampleIdx = chunkIndex * CHUNK_SUBDIVISIONS;
    const startDistance = chunkIndex * CHUNK_LENGTH;
    const endDistance = startDistance + CHUNK_LENGTH;

    const samples = this.allSamples.slice(startSampleIdx, startSampleIdx + CHUNK_SUBDIVISIONS + 1);

    const bumps: RoadBumpFeature[] = [];
    const midDist = startDistance + 125;
    if (midDist > 30 && midDist < ROUTE_LENGTH - 400 && !isInTunnel(midDist)) {
      const h1 = hashIndex(chunkIndex, 17);
      const h3 = hashIndex(chunkIndex, 97);
      const stage = getStageAt(midDist);
      const count =
        stage.biome === 'alpine_forest' || stage.biome === 'high_pass' ? 3 : h1 > 0.4 ? 2 : 1;

      for (let b = 0; b < count; b++) {
        const hb1 = hashIndex(chunkIndex * 7 + b, 31);
        const hb2 = hashIndex(chunkIndex * 7 + b, 71);
        const d = startDistance + 28 + ((b + hb1 * 0.65) / count) * (CHUNK_LENGTH - 56);
        if (d < 25 || d > ROUTE_LENGTH - 400 || isInTunnel(d)) continue;

        const isJoint = hb2 > 0.8 && b === 0;
        if (isJoint) {
          bumps.push({
            kind: 'joint',
            distance: d,
            lateralOffset: 0,
            radiusX: 7.4,
            radiusZ: 0.38,
            amplitude: 0.028,
          });
        } else {
          const laneSign = hb1 > 0.42 ? 1 : -1;
          const lat = laneSign * (1.1 + hb2 * 2.8);
          bumps.push({
            kind: hb2 > 0.35 ? 'pothole' : 'patch',
            distance: d,
            lateralOffset: lat,
            radiusX: 0.72 + hb1 * 0.42,
            radiusZ: 0.85 + h3 * 0.5,
            amplitude: hb2 > 0.35 ? -(0.048 + hb1 * 0.036) : 0.022,
          });
        }
      }
    }

    return {
      index: chunkIndex,
      startDistance,
      endDistance,
      samples,
      bumps,
    };
  }

  public dispose(): void {
    this.chunks.clear();
  }
}

export function computeRouteBiomeWeights(distance: number): RouteBiomeWeights {
  const d = THREE.MathUtils.clamp(distance, 0, ROUTE_LENGTH);
  const w: RouteBiomeWeights = [0, 0, 0, 0, 0, 0];
  const blendHalf = 150; // ~300 m smooth transition across stage boundaries

  let activeIdx = 0;
  for (let i = 0; i < PASSO_SERA_STAGES.length; i++) {
    if (d < PASSO_SERA_STAGES[i].endDistance || i === PASSO_SERA_STAGES.length - 1) {
      activeIdx = i;
      break;
    }
  }

  const stage = PASSO_SERA_STAGES[activeIdx];
  const curBiome = ROUTE_BIOME_INDEX[stage.biome];
  w[curBiome] = 1;

  if (activeIdx < PASSO_SERA_STAGES.length - 1) {
    const distToEnd = stage.endDistance - d;
    if (distToEnd < blendHalf) {
      const nextBiome = ROUTE_BIOME_INDEX[PASSO_SERA_STAGES[activeIdx + 1].biome];
      const t = THREE.MathUtils.smoothstep(1 - distToEnd / blendHalf, 0, 1) * 0.5;
      w[curBiome] = 1 - t;
      w[nextBiome] = t;
    }
  }
  if (activeIdx > 0) {
    const distFromStart = d - stage.startDistance;
    if (distFromStart < blendHalf) {
      const prevBiome = ROUTE_BIOME_INDEX[PASSO_SERA_STAGES[activeIdx - 1].biome];
      const t = THREE.MathUtils.smoothstep(1 - distFromStart / blendHalf, 0, 1) * 0.5;
      w[curBiome] = 1 - t;
      w[prevBiome] = t;
    }
  }

  return w;
}

function mapRouteToLegacyWeights(rw: RouteBiomeWeights): [number, number, number, number] {
  // [0]=coastal/beach, [1]=mountain cliffs, [2]=red rock/vineyards, [3]=pine forest/bluff
  return [
    rw[4] * 0.45 + rw[5],
    rw[2] + rw[4] * 0.55,
    rw[3],
    rw[0] + rw[1],
  ];
}

export function computeBiomeWeights(distance: number): [number, number, number, number] {
  return mapRouteToLegacyWeights(computeRouteBiomeWeights(distance));
}

export function getDominantBiomeName(weights: [number, number, number, number]): string {
  let best = 0;
  for (let i = 1; i < 4; i++) {
    if (weights[i] > weights[best]) best = i;
  }
  return BIOME_NAMES[best];
}

function buildCentripetalCurve(
  cps: readonly { x: number; z: number; elevation: number }[],
  horizScale: number
): THREE.CatmullRomCurve3 {
  const pts = cps.map(
    (cp) => new THREE.Vector3(cp.x * horizScale, cp.elevation, cp.z * horizScale)
  );
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);
  curve.arcLengthDivisions = 4800;
  return curve;
}

function interpolateControlAttrs(
  cps: readonly { bank: number; roadHalfWidth: number }[],
  cpArcU: number[],
  u: number
): { bank: number; roadHalfWidth: number } {
  const n = cps.length;
  if (u <= 0) return { bank: cps[0].bank, roadHalfWidth: cps[0].roadHalfWidth };
  if (u >= 1) return { bank: cps[n - 1].bank, roadHalfWidth: cps[n - 1].roadHalfWidth };

  for (let i = 0; i < n - 1; i++) {
    if (u <= cpArcU[i + 1]) {
      const span = Math.max(1e-6, cpArcU[i + 1] - cpArcU[i]);
      const t = THREE.MathUtils.clamp((u - cpArcU[i]) / span, 0, 1);
      const s = t * t * (3 - 2 * t);
      return {
        bank: THREE.MathUtils.lerp(cps[i].bank, cps[i + 1].bank, s),
        roadHalfWidth: THREE.MathUtils.lerp(cps[i].roadHalfWidth, cps[i + 1].roadHalfWidth, s),
      };
    }
  }
  return { bank: cps[n - 1].bank, roadHalfWidth: cps[n - 1].roadHalfWidth };
}

function hashIndex(idx: number, salt: number): number {
  const n = Math.sin(idx * 12.9898 + salt * 78.233) * 43758.5453;
  return n - Math.floor(n);
}
