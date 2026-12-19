import * as THREE from 'three';
import {
  CHUNK_SUBDIVISIONS,
  HighwaySpline,
  LAKE_WATER_Y,
  MAX_CHUNK_INDEX,
  SplineChunk,
} from './HighwaySpline';
import { CURB_OUTER_OFFSET, INLAND_VERGE_WIDTH } from './RoadMesh';
import { STAGE_BIOME_LIST } from './biomes';
import { type RoadSample2D, WorldHeightfield } from './WorldHeightfield';

export interface TerrainSurfaceSample {
  position: THREE.Vector3;
  normal: THREE.Vector3;
  slope: number;
}

export interface TerrainChunkData {
  index: number;
  group: THREE.Group;
  geometries: THREE.BufferGeometry[];
  inlandGrid: {
    positions: Float32Array;
    normals: Float32Array;
    rings: number;
    cols: number;
  };
  beachGrid: {
    positions: Float32Array;
    normals: Float32Array;
    rings: number;
    cols: number;
  };
}

export interface TerrainOptions {
  scene: THREE.Scene;
  spline: HighwaySpline;
}

const COAST_TEX_WIDTH = 512;

/**
 * Infinite chunk-streaming 4-biome coastal terrain (250m chunks).
 * Left (-right) is Beach & Ocean slope; Right (+right) is Inland Mountains & Cliffs.
 * Also maintains a rolling 512x1 coastline depth lookup texture for Ocean.ts so
 * shoreline foam & shallow turquoise water follow the endless coast accurately.
 */
const BEACH_LAT_OFFSETS = [0.0, 3.0, 9.0, 20.0, 38.0, 62.0, 94.0, 140.0, 200.0];

export class Terrain {
  public readonly coastTexture: THREE.DataTexture;
  public coastWindowMinZ = -2400;
  public coastWindowMaxZ = 600;
  public coastWindowCenterX = 0;

  private readonly scene: THREE.Scene;
  private readonly spline: HighwaySpline;
  private readonly heightfield: WorldHeightfield;
  private readonly terrainMat: THREE.MeshStandardMaterial;
  private readonly lakeWaterMat: THREE.MeshPhysicalMaterial;
  private readonly mistMat: THREE.MeshBasicMaterial;
  private readonly islandMat: THREE.MeshStandardMaterial;
  private readonly distantHazeUniform = { value: new THREE.Color(0x90aec6) };
  private readonly islandsGroup = new THREE.Group();
  private readonly chunks = new Map<number, TerrainChunkData>();
  private readonly coastTexData = new Uint8Array(COAST_TEX_WIDTH * 4);
  private lastCoastCenterChunk = -999;

  constructor(options: TerrainOptions) {
    this.scene = options.scene;
    this.spline = options.spline;

    // Build single-source-of-truth world-space heightfield from all spline samples
    const hfSamples: RoadSample2D[] = [];
    for (let c = 0; c <= MAX_CHUNK_INDEX; c++) {
      const sc = this.spline.getChunk(c);
      for (let i = 0; i < sc.samples.length; i += 2) {
        const s = sc.samples[i];
        let bestB = 0;
        let bestW = -1;
        for (let b = 0; b < 6; b++) {
          if (s.routeBiomeWeights[b] > bestW) {
            bestW = s.routeBiomeWeights[b];
            bestB = b;
          }
        }
        hfSamples.push({
          x: s.position.x,
          z: s.position.z,
          y: s.position.y,
          halfWidth: s.roadHalfWidth,
          biomeIndex: bestB,
        });
      }
    }
    this.heightfield = new WorldHeightfield(hfSamples);

    this.terrainMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.01,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });

    // Cheap world-space triplanar-style rock/soil/grass macro detail + gully shading + clean-air distant blue fade
    this.terrainMat.onBeforeCompile = (shader) => {
      shader.uniforms.uDistantHaze = this.distantHazeUniform;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nvarying vec3 vWorldPosHaze;\nvarying vec3 vTerrainNormW;'
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
           vWorldPosHaze = (modelMatrix * vec4(transformed, 1.0)).xyz;
           vTerrainNormW = normalize(mat3(modelMatrix) * objectNormal);`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform vec3 uDistantHaze;
           varying vec3 vWorldPosHaze;
           varying vec3 vTerrainNormW;
           float tHash21(vec2 p) {
             p = fract(p * vec2(127.1, 311.7));
             p += dot(p, p + 34.23);
             return fract(p.x * p.y);
           }
           float tNoise2(vec2 p) {
             vec2 i = floor(p);
             vec2 f = fract(p);
             vec2 u = f * f * (3.0 - 2.0 * f);
             return mix(
               mix(tHash21(i), tHash21(i + vec2(1.0, 0.0)), u.x),
               mix(tHash21(i + vec2(0.0, 1.0)), tHash21(i + vec2(1.0, 1.0)), u.x),
               u.y
             );
           }`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           // Phase 4: Multi-band alpine terrain material (meadow, forest floor, scree, rock strata, snow)
           float macro = tNoise2(vWorldPosHaze.xz * 0.0085);
           float midN = tNoise2(vWorldPosHaze.xz * 0.032 + vec2(17.3, -9.1));
           float detail = tNoise2(vWorldPosHaze.xz * 0.14);
           float slopeSteep = 1.0 - clamp(vTerrainNormW.y, 0.0, 1.0);
           float strata = sin(vWorldPosHaze.y * 0.42 + macro * 6.0 + vWorldPosHaze.x * 0.018) * 0.5 + 0.5;

           // Meadow grass (two tones) + darker forest floor
           vec3 meadowFresh = vec3(0.24, 0.36, 0.15);
           vec3 meadowDry = vec3(0.38, 0.37, 0.19);
           vec3 forestFloor = vec3(0.16, 0.21, 0.13);
           vec3 vegCol = mix(meadowFresh, meadowDry, smoothstep(0.32, 0.72, macro));
           vegCol = mix(vegCol, forestFloor, smoothstep(0.25, 0.75, midN) * 0.45);
           vegCol *= 0.88 + detail * 0.24;

           // Scree (mid-steep) & stratified grey-ochre rock (steep cliffs)
           vec3 screeCol = vec3(0.42, 0.40, 0.36) * (0.85 + detail * 0.30);
           vec3 rockLight = vec3(0.48, 0.47, 0.45);
           vec3 rockDark = vec3(0.26, 0.25, 0.24);
           vec3 rockCol = mix(rockDark, rockLight, strata * 0.65 + detail * 0.35);

           // Only blend alpine rock/scree/snow above y = 550m so coastal beaches keep sand vertex colors!
           float alpineMask = smoothstep(420.0, 620.0, vWorldPosHaze.y);
           float screeW = smoothstep(0.10, 0.24, slopeSteep) * (1.0 - smoothstep(0.28, 0.42, slopeSteep));
           float rockW = smoothstep(0.24, 0.44, slopeSteep);

           vec3 alpineCol = mix(vegCol, screeCol, screeW * 0.85);
           alpineCol = mix(alpineCol, rockCol, rockW);

           // Snow caps above alpine snow line (~860 m) on slopes < ~50 deg (steep rock stays dark!)
           float snowH = smoothstep(820.0 + macro * 95.0, 990.0 + macro * 95.0, vWorldPosHaze.y);
           float snowSlope = 1.0 - smoothstep(0.26, 0.40, slopeSteep);
           vec3 snowCol = vec3(0.90, 0.94, 0.98) * (0.94 + detail * 0.12);
           alpineCol = mix(alpineCol, snowCol, snowH * snowSlope * 0.92);

           diffuseColor.rgb = mix(diffuseColor.rgb * (0.9 + detail * 0.2), alpineCol, alpineMask * 0.82);`
        )
        .replace(
          '#include <fog_fragment>',
          `#include <fog_fragment>
           float hDist = distance(cameraPosition, vWorldPosHaze);
           float heightBand = clamp((vWorldPosHaze.y - cameraPosition.y + 40.0) / 320.0, 0.0, 1.0);
           float blueFade = smoothstep(420.0, 2200.0, hDist) * (0.18 + 0.28 * heightBand);
           gl_FragColor.rgb = mix(gl_FragColor.rgb, uDistantHaze, clamp(blueFade, 0.0, 0.48));`
        );
    };

    // Clear vivid alpine teal-blue lake material (opaque, low metalness so it never turns silvery-grey!)
    this.lakeWaterMat = new THREE.MeshPhysicalMaterial({
      color: 0x16a2b5,
      emissive: 0x063f54,
      emissiveIntensity: 0.35,
      roughness: 0.14,
      metalness: 0.06,
      clearcoat: 0.65,
      clearcoatRoughness: 0.08,
      envMapIntensity: 0.95,
      side: THREE.DoubleSide,
    });

    // Subtle morning mist whisper over alpine lake (Stage 1)
    this.mistMat = new THREE.MeshBasicMaterial({
      color: 0xe6f2fc,
      transparent: true,
      opacity: 0.09,
      depthWrite: false,
    });

    // Distant hazy Mediterranean islands off the coast in Stages 5–6
    this.islandMat = new THREE.MeshStandardMaterial({
      color: 0x7b93a8,
      roughness: 0.96,
      metalness: 0.0,
    });
    this.buildDistantIslands();
    this.scene.add(this.islandsGroup);

    this.coastTexture = new THREE.DataTexture(
      this.coastTexData,
      COAST_TEX_WIDTH,
      1,
      THREE.RGBAFormat
    );
    this.coastTexture.minFilter = THREE.LinearFilter;
    this.coastTexture.magFilter = THREE.LinearFilter;
    this.coastTexture.wrapS = THREE.ClampToEdgeWrapping;
    this.coastTexture.wrapT = THREE.ClampToEdgeWrapping;

    this.ensureChunksAround(0, 0, 8);
  }

  public ensureChunksAround(centerIndex: number, behind = 3, ahead = 8): void {
    const clampedCenter = THREE.MathUtils.clamp(centerIndex, 0, MAX_CHUNK_INDEX);
    const minBuild = Math.max(0, clampedCenter - behind);
    const maxBuild = Math.min(MAX_CHUNK_INDEX, clampedCenter + ahead);
    const minKeep = Math.max(0, minBuild - 1);
    const maxKeep = Math.min(MAX_CHUNK_INDEX, maxBuild + 1);
    let changed = false;

    for (let idx = minBuild; idx <= maxBuild; idx++) {
      if (!this.chunks.has(idx)) {
        const res = this.buildChunk(idx);
        this.chunks.set(idx, res);
        this.scene.add(res.group);
        changed = true;
      }
    }

    for (const [key, res] of this.chunks.entries()) {
      if (key < minKeep || key > maxKeep) {
        this.scene.remove(res.group);
        for (const geo of res.geometries) geo.dispose();
        this.chunks.delete(key);
        changed = true;
      }
    }

    if (changed || Math.abs(centerIndex - this.lastCoastCenterChunk) >= 1) {
      this.lastCoastCenterChunk = centerIndex;
      this.updateCoastlineLookup(minBuild, maxBuild);
    }
  }

  public setAtmosphere(distantHazeColor: THREE.Color): void {
    this.distantHazeUniform.value.copy(distantHazeColor);
  }

  public setVisible(visible: boolean): void {
    for (const c of this.chunks.values()) c.group.visible = visible;
    this.islandsGroup.visible = visible;
  }

  public setWireframe(enabled: boolean): void {
    this.terrainMat.wireframe = enabled;
  }

  /**
   * Single-source-of-truth terrain height query at world (x, z).
   * Pure world-space heightfield f(x, z): mathematically impossible to fold over on hairpins.
   */
  public heightAt(x: number, z: number): number {
    return this.heightfield.heightAt(x, z);
  }

  public normalAt(x: number, z: number, out: THREE.Vector3): THREE.Vector3 {
    this.heightfield.normalAt(x, z, out);
    return out;
  }

  private buildDistantIslands(): void {
    // Legacy ConeGeometry islands removed intentionally — replaced by ridged MountainBackdrop rings.
  }

  public getChunk(chunkIndex: number): TerrainChunkData | undefined {
    return this.chunks.get(chunkIndex);
  }

  public sampleInlandSurface(
    chunkIndex: number,
    uRing: number,
    uCol: number,
    out: TerrainSurfaceSample
  ): boolean {
    const chunk = this.chunks.get(chunkIndex);
    if (!chunk) return false;
    sampleGridBilinear(chunk.inlandGrid, uRing, uCol, out);
    return true;
  }

  /**
   * Samples 4 corners around a prop's footprint (duRing, duCol) and sets out.position.y
   * to the LOWEST terrain height across the footprint so bases never float on slopes.
   */
  public sampleLowestInFootprint(
    chunkIndex: number,
    uRing: number,
    uCol: number,
    duRing: number,
    duCol: number,
    isBeach: boolean,
    out: TerrainSurfaceSample
  ): boolean {
    const chunk = this.chunks.get(chunkIndex);
    if (!chunk) return false;
    const grid = isBeach ? chunk.beachGrid : chunk.inlandGrid;
    sampleGridBilinear(grid, uRing, uCol, out);
    let minY = out.position.y;

    const tmp: TerrainSurfaceSample = {
      position: new THREE.Vector3(),
      normal: new THREE.Vector3(),
      slope: 0,
    };
    const offsets: [number, number][] = [
      [-duRing, -duCol],
      [duRing, -duCol],
      [-duRing, duCol],
      [duRing, duCol],
    ];
    for (let i = 0; i < 4; i++) {
      sampleGridBilinear(
        grid,
        THREE.MathUtils.clamp(uRing + offsets[i][0], 0, 0.9999),
        THREE.MathUtils.clamp(uCol + offsets[i][1], 0, 0.9999),
        tmp
      );
      if (tmp.position.y < minY) minY = tmp.position.y;
    }
    out.position.y = minY;
    return true;
  }

  public sampleBeachSurface(
    chunkIndex: number,
    uRing: number,
    uCol: number,
    out: TerrainSurfaceSample
  ): boolean {
    const chunk = this.chunks.get(chunkIndex);
    if (!chunk) return false;
    sampleGridBilinear(chunk.beachGrid, uRing, uCol, out);
    return true;
  }

  /**
   * Samples exact beach surface position & normal at `distFromCurbMeters` (0..200m)
   * outward toward the ocean from the beach shoulder edge.
   */
  public sampleBeachAtOffset(
    chunkIndex: number,
    uRing: number,
    distFromCurbMeters: number,
    out: TerrainSurfaceSample
  ): boolean {
    const chunk = this.chunks.get(chunkIndex);
    if (!chunk) return false;

    const d = THREE.MathUtils.clamp(distFromCurbMeters, 0, 199.9);
    let colF = 0;
    for (let j = 0; j < BEACH_LAT_OFFSETS.length - 1; j++) {
      const a = BEACH_LAT_OFFSETS[j];
      const b = BEACH_LAT_OFFSETS[j + 1];
      if (d <= b || j === BEACH_LAT_OFFSETS.length - 2) {
        colF = j + THREE.MathUtils.clamp((d - a) / (b - a), 0, 1);
        break;
      }
    }

    const uCol = colF / (BEACH_LAT_OFFSETS.length - 1);
    sampleGridBilinear(chunk.beachGrid, uRing, uCol, out);
    return true;
  }

  private buildChunk(chunkIndex: number): TerrainChunkData {
    const splineChunk = this.spline.getChunk(chunkIndex);
    const group = new THREE.Group();

    const inland = this.buildInlandSection(splineChunk);
    const beach = this.buildBeachSection(splineChunk);

    const inlandMesh = new THREE.Mesh(inland.geo, this.terrainMat);
    inlandMesh.receiveShadow = true;
    inlandMesh.castShadow = true;

    const beachMesh = new THREE.Mesh(beach.geo, this.terrainMat);
    beachMesh.receiveShadow = true;

    group.add(inlandMesh, beachMesh);

    const geometries: THREE.BufferGeometry[] = [inland.geo, beach.geo];

    // Add tranquil mirror-like alpine lake water + low morning mist in Stage 1 (Lago di Sera)
    const midSample = splineChunk.samples[Math.floor(splineChunk.samples.length * 0.5)];
    if (midSample.routeBiomeWeights[0] > 0.15) {
      const lakeGeo = this.buildAlpineLakeSheet(splineChunk);
      geometries.push(lakeGeo);
      const lakeMesh = new THREE.Mesh(lakeGeo, this.lakeWaterMat);
      lakeMesh.receiveShadow = true;
      group.add(lakeMesh);

      const mistGeo = lakeGeo.clone();
      mistGeo.translate(0, 2.2, 0);
      geometries.push(mistGeo);
      const mistMesh = new THREE.Mesh(mistGeo, this.mistMat);
      group.add(mistMesh);
    }

    return {
      index: chunkIndex,
      group,
      geometries,
      inlandGrid: inland.grid,
      beachGrid: beach.grid,
    };
  }

  private buildAlpineLakeSheet(splineChunk: SplineChunk): THREE.BufferGeometry {
    const step = 5;
    const rings = Math.floor(CHUNK_SUBDIVISIONS / step);
    const positions = new Float32Array((rings + 1) * 2 * 3);
    const indices: number[] = [];
    const pt = new THREE.Vector3();

    for (let i = 0; i <= rings; i++) {
      const s = splineChunk.samples[Math.min(CHUNK_SUBDIVISIONS, i * step)];
      const nearOff = -(s.roadHalfWidth + 1.5);
      const farOff = -(s.roadHalfWidth + 240.0);

      pt.copy(s.position).addScaledVector(s.right, farOff);
      const v0 = i * 2;
      positions[v0 * 3] = pt.x;
      positions[v0 * 3 + 1] = LAKE_WATER_Y;
      positions[v0 * 3 + 2] = pt.z;

      pt.copy(s.position).addScaledVector(s.right, nearOff);
      const v1 = v0 + 1;
      positions[v1 * 3] = pt.x;
      positions[v1 * 3 + 1] = LAKE_WATER_Y;
      positions[v1 * 3 + 2] = pt.z;
    }
    for (let i = 0; i < rings; i++) {
      const v0 = i * 2;
      // Winding (v0, v0+1, v0+2) = (+X) x (-Z) = +Y upward normal so lake is visible from above
      indices.push(v0, v0 + 1, v0 + 2, v0 + 1, v0 + 3, v0 + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * Right side (+right, Inland): builds steep cliffs, canyon strata, and rolling forested hills.
   */
  private buildInlandSection(splineChunk: SplineChunk) {
    // Subsample every 2 spline steps (10m per terrain ring) for fast streaming
    const step = 2;
    const rings = CHUNK_SUBDIVISIONS / step; // 25 rings per 250m chunk
    // Densified near-road lateral offsets (4-5m spacing near road, capped at 320m so hairpins never cast roof slabs over adjacent road!)
    const latOffsets = [
      0.0, 2.5, 5.5, 9.5, 14.0, 19.5, 26.0, 34.0, 44.0, 58.0, 76.0, 98.0, 126.0, 162.0, 206.0, 260.0, 320.0,
    ];
    const cols = latOffsets.length;
    const positions = new Float32Array((rings + 1) * cols * 3);
    const colors = new Float32Array((rings + 1) * cols * 3);
    const indices: number[] = [];

    const edgePt = new THREE.Vector3();
    const pt = new THREE.Vector3();

    const biomeRock = new THREE.Color();
    const biomeGrass = new THREE.Color();
    const scratchCol = new THREE.Color();

    for (let i = 0; i <= rings; i++) {
      const s = splineChunk.samples[i * step];
      const startLat = s.roadHalfWidth + INLAND_VERGE_WIDTH - 0.05;
      edgePt.copy(s.position).addScaledVector(s.right, startLat).addScaledVector(s.normal, -0.02);

      for (let j = 0; j < cols; j++) {
        const d = latOffsets[j];
        const vIdx = i * cols + j;
        pt.copy(edgePt).addScaledVector(s.right, d);

        if (j === 0) {
          pt.y = edgePt.y;
        } else {
          // Single-source-of-truth world-space heightfield + fold-over clamp:
          // Never allow vertices pushed along s.right to cross over adjacent hairpin road beds!
          pt.y = this.heightfield.heightAt(pt.x, pt.z);
        }

        positions[vIdx * 3] = pt.x;
        positions[vIdx * 3 + 1] = pt.y;
        positions[vIdx * 3 + 2] = pt.z;
      }
    }

    // +right x +tangent = +Y up
    for (let i = 0; i < rings; i++) {
      for (let j = 0; j < cols - 1; j++) {
        const v00 = i * cols + j;
        const v01 = v00 + 1;
        const v10 = (i + 1) * cols + j;
        const v11 = v10 + 1;
        indices.push(v00, v01, v10, v01, v11, v10);
      }
    }

    // Analytic normals from the heightfield gradient (smooth across chunk boundaries, zero faceting!)
    const normalsArr = new Float32Array((rings + 1) * cols * 3);
    const nTmp = new THREE.Vector3();
    for (let k = 0; k < (rings + 1) * cols; k++) {
      const px = positions[k * 3];
      const pz = positions[k * 3 + 2];
      this.heightfield.normalAt(px, pz, nTmp);
      normalsArr[k * 3] = nTmp.x;
      normalsArr[k * 3 + 1] = nTmp.y;
      normalsArr[k * 3 + 2] = nTmp.z;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normalsArr, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setIndex(indices);

    const normalAttr = geo.getAttribute('normal') as THREE.BufferAttribute;
    const colorAttr = geo.getAttribute('color') as THREE.BufferAttribute;
    const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;

    const snowCol = new THREE.Color(0xe6ecf2);
    const biomeEdge = new THREE.Color();
    const biomeAccent = new THREE.Color();
    const biomeCrevice = new THREE.Color();

    for (let i = 0; i <= rings; i++) {
      const s = splineChunk.samples[i * step];
      const rw = s.routeBiomeWeights;
      biomeRock.setRGB(0, 0, 0);
      biomeGrass.setRGB(0, 0, 0);
      biomeEdge.setRGB(0, 0, 0);
      biomeAccent.setRGB(0, 0, 0);
      biomeCrevice.setRGB(0, 0, 0);

      for (let b = 0; b < 6; b++) {
        const w = rw[b];
        if (w <= 0.0001) continue;
        const pal = STAGE_BIOME_LIST[b].groundPalette;
        scratchCol.setHex(pal.rock);
        biomeRock.r += scratchCol.r * w;
        biomeRock.g += scratchCol.g * w;
        biomeRock.b += scratchCol.b * w;
        scratchCol.setHex(pal.foliage);
        biomeGrass.r += scratchCol.r * w;
        biomeGrass.g += scratchCol.g * w;
        biomeGrass.b += scratchCol.b * w;
        scratchCol.setHex(pal.roadEdge);
        biomeEdge.r += scratchCol.r * w;
        biomeEdge.g += scratchCol.g * w;
        biomeEdge.b += scratchCol.b * w;
        scratchCol.setHex(pal.accent);
        biomeAccent.r += scratchCol.r * w;
        biomeAccent.g += scratchCol.g * w;
        biomeAccent.b += scratchCol.b * w;
        scratchCol.setHex(pal.crevice);
        biomeCrevice.r += scratchCol.r * w;
        biomeCrevice.g += scratchCol.g * w;
        biomeCrevice.b += scratchCol.b * w;
      }

      for (let j = 0; j < cols; j++) {
        const vIdx = i * cols + j;
        const ny = normalAttr.getY(vIdx);
        const px = posAttr.getX(vIdx);
        const py = posAttr.getY(vIdx);
        const pz = posAttr.getZ(vIdx);

        const slopeSteepness = 1.0 - THREE.MathUtils.clamp(ny, 0, 1);
        const creviceNoise = fbm2D(px * 0.025 + 7.1, pz * 0.025 - 3.4);
        const grassNoise = fbm2D(px * 0.008 - 5.2, pz * 0.008 + 3.8);

        if (j === 0) {
          scratchCol.copy(biomeEdge);
        } else if (slopeSteepness > 0.22) {
          scratchCol.copy(biomeRock).lerp(
            biomeCrevice,
            creviceNoise * THREE.MathUtils.smoothstep(slopeSteepness, 0.22, 0.52) * 0.65
          );
        } else {
          // Baked forest floor & meadow variation + subtle gully ambient occlusion
          const grassMix = THREE.MathUtils.smoothstep(grassNoise, 0.24, 0.72);
          scratchCol.copy(biomeRock).lerp(biomeGrass, grassMix);
          const gullyAo = 0.86 + creviceNoise * 0.22;
          scratchCol.multiplyScalar(gullyAo);
        }

        // Vineyard terraced golden accent stripes (Stage 4)
        if (rw[3] > 0.15 && j > 1 && slopeSteepness < 0.35) {
          const rowBand = Math.sin(latOffsets[j] * 0.32 + grassNoise * 2.0) * 0.5 + 0.5;
          scratchCol.lerp(biomeAccent, rowBand * rw[3] * 0.42);
        }

        // High-pass snow patches on upper ledges & flatter limestone shelves (Stage 3)
        if (rw[2] > 0.12 && py > s.position.y + 12.0 && slopeSteepness < 0.34) {
          const snowNoise = fbm2D(px * 0.018 + 3.1, pz * 0.018 - 8.4);
          const snowAmt =
            THREE.MathUtils.smoothstep(snowNoise, 0.46, 0.68) *
            THREE.MathUtils.smoothstep(py - s.position.y, 12, 42) *
            rw[2];
          scratchCol.lerp(snowCol, snowAmt * 0.88);
        }

        colorAttr.setXYZ(vIdx, scratchCol.r, scratchCol.g, scratchCol.b);
      }
    }
    colorAttr.needsUpdate = true;

    return {
      geo,
      grid: {
        positions,
        normals: normalAttr.array as Float32Array,
        rings,
        cols,
      },
    };
  }

  /**
   * Left side (-right, Ocean): builds golden sandy dunes/beaches sloping into the Pacific.
   */
  private buildBeachSection(splineChunk: SplineChunk) {
    const step = 2;
    const rings = CHUNK_SUBDIVISIONS / step;
    const latOffsets = BEACH_LAT_OFFSETS;
    const cols = latOffsets.length;
    const positions = new Float32Array((rings + 1) * cols * 3);
    const colors = new Float32Array((rings + 1) * cols * 3);
    const indices: number[] = [];

    const edgePt = new THREE.Vector3();
    const pt = new THREE.Vector3();

    const bluffSand = new THREE.Color(0xb69368);
    const drySand = new THREE.Color(0xdec298);
    const wetSand = new THREE.Color(0xa68963);
    const redBluff = new THREE.Color(0xa6563a);
    const slateRock = new THREE.Color(0x5b5c5d);
    const scratchCol = new THREE.Color();

    for (let i = 0; i <= rings; i++) {
      const s = splineChunk.samples[i * step];
      const rw = s.routeBiomeWeights;
      const startLat = -(s.roadHalfWidth + CURB_OUTER_OFFSET + 0.15);
      edgePt.copy(s.position).addScaledVector(s.right, startLat).addScaledVector(s.normal, -0.06);

      for (let j = 0; j < cols; j++) {
        const d = latOffsets[j];
        const vIdx = i * cols + j;
        pt.copy(edgePt).addScaledVector(s.right, -d);

        if (j === 0) {
          pt.y = edgePt.y;
        } else {
          pt.y = this.heightfield.heightAt(pt.x, pt.z);
        }

        positions[vIdx * 3] = pt.x;
        positions[vIdx * 3 + 1] = pt.y;
        positions[vIdx * 3 + 2] = pt.z;

        const coveNoise = fbm2D(pt.x * 0.01, pt.z * 0.01);
        const relY = pt.y - edgePt.y;
        const alpineGrass = 0x4c683d;
        const vineyardGold = 0x867d42;
        const graniteGrey = 0x626569;

        // Sea/Lake biomes vs mountain biomes vertex color
        if (rw[4] + rw[5] > 0.35 && pt.y <= 6.0) {
          scratchCol.copy(pt.y > 1.2 ? drySand : wetSand);
        } else if (rw[0] > 0.35) {
          scratchCol.setHex(pt.y > LAKE_WATER_Y + 0.4 ? 0x9b8e78 : 0x5c5b52);
        } else if (rw[2] > 0.35) {
          scratchCol.setHex(graniteGrey).lerp(slateRock, coveNoise * 0.5);
        } else if (rw[3] > 0.35) {
          scratchCol.setHex(vineyardGold).lerp(bluffSand, Math.abs(Math.sin(d * 0.25)) * 0.35);
        } else if (rw[1] > 0.35) {
          scratchCol.setHex(alpineGrass).lerp(slateRock, THREE.MathUtils.clamp(-relY / 35, 0, 0.7));
        } else {
          scratchCol
            .copy(bluffSand)
            .lerp(redBluff, rw[3] * 0.4)
            .lerp(slateRock, THREE.MathUtils.smoothstep(coveNoise, 0.45, 0.8) * 0.45);
        }

        colors[vIdx * 3] = scratchCol.r;
        colors[vIdx * 3 + 1] = scratchCol.g;
        colors[vIdx * 3 + 2] = scratchCol.b;
      }
    }

    // Flip winding for -right x +tangent so normals face upward (+Y)
    for (let i = 0; i < rings; i++) {
      for (let j = 0; j < cols - 1; j++) {
        const v00 = i * cols + j;
        const v01 = v00 + 1;
        const v10 = (i + 1) * cols + j;
        const v11 = v10 + 1;
        indices.push(v00, v10, v01, v01, v10, v11);
      }
    }

    // Analytic normals from the heightfield gradient (smooth across chunk boundaries, zero faceting!)
    const normalsArr = new Float32Array((rings + 1) * cols * 3);
    const nTmp = new THREE.Vector3();
    for (let k = 0; k < (rings + 1) * cols; k++) {
      const px = positions[k * 3];
      const pz = positions[k * 3 + 2];
      this.heightfield.normalAt(px, pz, nTmp);
      normalsArr[k * 3] = nTmp.x;
      normalsArr[k * 3 + 1] = nTmp.y;
      normalsArr[k * 3 + 2] = nTmp.z;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normalsArr, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setIndex(indices);

    const normalAttr = geo.getAttribute('normal') as THREE.BufferAttribute;

    return {
      geo,
      grid: {
        positions,
        normals: normalAttr.array as Float32Array,
        rings,
        cols,
      },
    };
  }

  /**
   * Packs active highway chunks' roadX, roadY, and beachWidthFactor into a
   * rolling 512x1 RGBA DataTexture indexed by world Z for Ocean.ts shoreline foam.
   */
  private updateCoastlineLookup(minChunk: number, maxChunk: number): void {
    const samples: { x: number; y: number; z: number; beachW: number }[] = [];
    let sumX = 0;

    for (let c = minChunk; c <= maxChunk; c++) {
      const sc = this.spline.getChunk(c);
      for (let i = 0; i < sc.samples.length; i += 2) {
        const s = sc.samples[i];
        samples.push({
          x: s.position.x,
          y: s.position.y,
          z: s.position.z,
          beachW: s.biomeWeights[0],
        });
        sumX += s.position.x;
      }
    }

    if (samples.length < 2) return;

    this.coastWindowCenterX = sumX / samples.length;
    // Note: highway travels toward -Z, so samples[last].z < samples[0].z
    const maxZ = samples[0].z + 150;
    const minZ = samples[samples.length - 1].z - 150;
    this.coastWindowMinZ = minZ;
    this.coastWindowMaxZ = maxZ;

    let cursor = 0;
    for (let k = 0; k < COAST_TEX_WIDTH; k++) {
      const wz = THREE.MathUtils.lerp(minZ, maxZ, (k + 0.5) / COAST_TEX_WIDTH);

      // Advance cursor since samples.z decreases monotonically; scan backwards from end
      while (cursor < samples.length - 2 && samples[cursor + 1].z > wz) {
        cursor++;
      }
      // Also handle when wz is larger than samples[cursor].z
      while (cursor > 0 && samples[cursor].z < wz) {
        cursor--;
      }

      const s0 = samples[cursor];
      const s1 = samples[Math.min(samples.length - 1, cursor + 1)];
      const dz = s0.z - s1.z;
      const t = dz > 1e-4 ? THREE.MathUtils.clamp((s0.z - wz) / dz, 0, 1) : 0;

      const rx = THREE.MathUtils.lerp(s0.x, s1.x, t);
      const ry = THREE.MathUtils.lerp(s0.y, s1.y, t);
      const bw = THREE.MathUtils.lerp(s0.beachW, s1.beachW, t);

      // Encode roadX relative to coastWindowCenterX in [-2400, +2400] with 16-bit precision in RG
      const normX = THREE.MathUtils.clamp((rx - this.coastWindowCenterX + 2400) / 4800, 0, 1);
      const scaledX = normX * 255;
      const hi = Math.floor(scaledX);
      const lo = Math.floor((scaledX - hi) * 255);

      const normY = THREE.MathUtils.clamp(ry / 64.0, 0, 1);
      const byteY = Math.round(normY * 255);
      const byteBW = Math.round(THREE.MathUtils.clamp(bw, 0, 1) * 255);

      const p = k * 4;
      this.coastTexData[p] = hi;
      this.coastTexData[p + 1] = lo;
      this.coastTexData[p + 2] = byteY;
      this.coastTexData[p + 3] = byteBW;
    }

    this.coastTexture.needsUpdate = true;
  }

  public dispose(): void {
    for (const res of this.chunks.values()) {
      this.scene.remove(res.group);
      for (const geo of res.geometries) geo.dispose();
    }
    this.chunks.clear();
    this.scene.remove(this.islandsGroup);
    this.islandsGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) obj.geometry.dispose();
    });
    this.coastTexture.dispose();
    this.terrainMat.dispose();
    this.lakeWaterMat.dispose();
    this.mistMat.dispose();
    this.islandMat.dispose();
  }
}

function sampleGridBilinear(
  grid: { positions: Float32Array; normals: Float32Array; rings: number; cols: number },
  uRing: number,
  uCol: number,
  out: TerrainSurfaceSample
): void {
  const { positions, normals, rings, cols } = grid;
  const clampedRing = THREE.MathUtils.clamp(uRing, 0, 0.9999);
  const clampedCol = THREE.MathUtils.clamp(uCol, 0, 0.9999);

  const ringF = clampedRing * rings;
  const colF = clampedCol * (cols - 1);

  const i0 = Math.min(rings - 1, Math.floor(ringF));
  const i1 = i0 + 1;
  const j0 = Math.floor(colF);
  const j1 = Math.min(cols - 1, j0 + 1);

  const fi = ringF - i0;
  const fj = colF - j0;

  const idx00 = (i0 * cols + j0) * 3;
  const idx01 = (i0 * cols + j1) * 3;
  const idx10 = (i1 * cols + j0) * 3;
  const idx11 = (i1 * cols + j1) * 3;

  const w00 = (1 - fi) * (1 - fj);
  const w01 = (1 - fi) * fj;
  const w10 = fi * (1 - fj);
  const w11 = fi * fj;

  out.position.set(
    positions[idx00] * w00 + positions[idx01] * w01 + positions[idx10] * w10 + positions[idx11] * w11,
    positions[idx00 + 1] * w00 + positions[idx01 + 1] * w01 + positions[idx10 + 1] * w10 + positions[idx11 + 1] * w11,
    positions[idx00 + 2] * w00 + positions[idx01 + 2] * w01 + positions[idx10 + 2] * w10 + positions[idx11 + 2] * w11
  );

  out.normal
    .set(
      normals[idx00] * w00 + normals[idx01] * w01 + normals[idx10] * w10 + normals[idx11] * w11,
      normals[idx00 + 1] * w00 + normals[idx01 + 1] * w01 + normals[idx10 + 1] * w10 + normals[idx11 + 1] * w11,
      normals[idx00 + 2] * w00 + normals[idx01 + 2] * w01 + normals[idx10 + 2] * w10 + normals[idx11 + 2] * w11
    )
    .normalize();

  out.slope = 1 - THREE.MathUtils.clamp(out.normal.y, 0, 1);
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
    freq *= 2.02;
    amp *= 0.5;
  }
  return value;
}
