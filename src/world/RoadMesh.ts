import * as THREE from 'three';
import {
  CHUNK_LENGTH,
  HighwaySpline,
  MAX_CHUNK_INDEX,
  ROUTE_LENGTH,
  SplineChunk,
  TUNNEL_END,
  TUNNEL_START,
} from './HighwaySpline';
import { createAsphaltPBR, disposePBRTextureSet, PBRTextureSet } from '../textures/ProceduralPBR';

export const CURB_OUTER_OFFSET = 0.45;
export const INLAND_VERGE_WIDTH = 1.55;

export interface RoadMeshOptions {
  scene: THREE.Scene;
  spline: HighwaySpline;
  anisotropy: number;
}

interface RoadChunkResources {
  group: THREE.Group;
  geometries: THREE.BufferGeometry[];
}

/**
 * Infinite chunk-streaming highway road builder (250m chunks).
 * Left (-right) is Ocean side (concrete curb apron + W-beam guardrail or timber
 * beach fence in Pacific Beach Coast + delineator reflectors every 25m).
 * Right (+right) is Inland side (crumbling asphalt edge + textured gravel/dust verge).
 */
export class RoadMesh {
  private readonly scene: THREE.Scene;
  private readonly spline: HighwaySpline;
  private readonly chunks = new Map<number, RoadChunkResources>();

  private readonly asphaltPBR: PBRTextureSet;
  private readonly textures: THREE.Texture[] = [];
  private readonly materials: THREE.Material[] = [];

  // Shared materials across all chunks (zero shader stalls when streaming)
  private readonly asphaltMat: THREE.MeshStandardMaterial;
  private readonly yellowMat: THREE.MeshStandardMaterial;
  private readonly whiteMat: THREE.MeshStandardMaterial;
  private readonly curbMat: THREE.MeshStandardMaterial;
  private readonly gravelMat: THREE.MeshStandardMaterial;
  private readonly wornEdgeMat: THREE.MeshStandardMaterial;
  private readonly railMat: THREE.MeshStandardMaterial;
  private readonly whiteRailMat: THREE.MeshStandardMaterial;
  private readonly bollardMat: THREE.MeshStandardMaterial;
  private readonly crowdBarrierMat: THREE.MeshStandardMaterial;
  private readonly woodFenceMat: THREE.MeshStandardMaterial;
  private readonly reflectorMat: THREE.MeshStandardMaterial;
  private readonly potholeMat: THREE.MeshStandardMaterial;
  private readonly patchMat: THREE.MeshStandardMaterial;
  private readonly jointMat: THREE.MeshStandardMaterial;
  private readonly tunnelMat: THREE.MeshStandardMaterial;
  private readonly tunnelLightMat: THREE.MeshBasicMaterial;
  private readonly barrierStripeMat: THREE.MeshStandardMaterial;
  private readonly gantrySteelMat: THREE.MeshStandardMaterial;
  private readonly startBannerMat: THREE.MeshBasicMaterial;
  private readonly finishBannerMat: THREE.MeshBasicMaterial;
  private readonly checkerMat: THREE.MeshStandardMaterial;

  // Shared prop sub-geometries reused across chunk InstancedMeshes
  private readonly postGeo = new THREE.BoxGeometry(0.11, 0.78, 0.14);
  private readonly reflectorGeo = new THREE.BoxGeometry(0.06, 0.11, 0.06);
  private readonly woodPostGeo = new THREE.BoxGeometry(0.13, 0.88, 0.13);
  private readonly woodBeamGeo = new THREE.BoxGeometry(0.08, 0.11, 4.3);
  private readonly holeGeo = new THREE.PlaneGeometry(1.8, 2.0);
  private readonly jointGeo = new THREE.BoxGeometry(13.6, 0.04, 0.24);

  constructor(options: RoadMeshOptions) {
    this.scene = options.scene;
    this.spline = options.spline;

    this.holeGeo.rotateX(-Math.PI / 2);

    this.asphaltPBR = createAsphaltPBR({
      size: 1024,
      anisotropy: Math.min(options.anisotropy, 16),
      repeatX: 1.5,
      repeatY: 1,
    });

    this.asphaltMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.asphaltPBR.map,
      roughnessMap: this.asphaltPBR.roughnessMap,
      normalMap: this.asphaltPBR.normalMap,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughness: 0.86,
      metalness: 0.04,
      envMapIntensity: 1.0,
    });

    this.yellowMat = new THREE.MeshStandardMaterial({
      color: 0xdca12c,
      roughness: 0.74,
      metalness: 0.02,
      transparent: true,
      opacity: 0.90,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });

    this.whiteMat = new THREE.MeshStandardMaterial({
      color: 0xe2ddd2,
      roughness: 0.70,
      metalness: 0.02,
      transparent: true,
      opacity: 0.88,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });

    this.curbMat = new THREE.MeshStandardMaterial({
      color: 0xb6ada0,
      roughness: 0.90,
      metalness: 0.04,
    });

    const gravelTex = createGravelShoulderTexture();
    this.textures.push(gravelTex);
    this.gravelMat = new THREE.MeshStandardMaterial({
      map: gravelTex,
      color: 0xb39a7d,
      roughness: 0.96,
      metalness: 0.01,
    });

    this.wornEdgeMat = new THREE.MeshStandardMaterial({
      color: 0x3a3836,
      roughness: 0.94,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    this.railMat = new THREE.MeshStandardMaterial({
      color: 0xb2bac2,
      roughness: 0.38,
      metalness: 0.76,
    });

    this.whiteRailMat = new THREE.MeshStandardMaterial({
      color: 0xebe8e1,
      roughness: 0.42,
      metalness: 0.25,
    });

    this.bollardMat = new THREE.MeshStandardMaterial({
      color: 0xbeb7aa,
      roughness: 0.90,
      metalness: 0.04,
    });

    this.crowdBarrierMat = new THREE.MeshStandardMaterial({
      color: 0xc8cfd6,
      roughness: 0.38,
      metalness: 0.65,
    });

    this.woodFenceMat = new THREE.MeshStandardMaterial({
      color: 0x86694e,
      roughness: 0.92,
      metalness: 0.02,
    });

    this.reflectorMat = new THREE.MeshStandardMaterial({
      color: 0xff8a1f,
      emissive: 0xff6200,
      emissiveIntensity: 1.4,
      roughness: 0.25,
    });

    const potholeTex = createPotholeCrackTexture();
    this.textures.push(potholeTex);
    this.potholeMat = new THREE.MeshStandardMaterial({
      map: potholeTex,
      transparent: true,
      roughness: 0.96,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });

    this.patchMat = new THREE.MeshStandardMaterial({
      color: 0x262524,
      transparent: true,
      opacity: 0.72,
      roughness: 0.62,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });

    this.jointMat = new THREE.MeshStandardMaterial({
      color: 0x282b30,
      roughness: 0.55,
      metalness: 0.6,
    });

    this.tunnelMat = new THREE.MeshStandardMaterial({
      color: 0x454341,
      roughness: 0.92,
      metalness: 0.05,
      side: THREE.DoubleSide,
    });

    this.tunnelLightMat = new THREE.MeshBasicMaterial({
      color: 0xffd188,
    });

    const stripeTex = createBarrierStripeTexture();
    this.textures.push(stripeTex);
    this.barrierStripeMat = new THREE.MeshStandardMaterial({
      map: stripeTex,
      roughness: 0.72,
      metalness: 0.08,
    });

    this.gantrySteelMat = new THREE.MeshStandardMaterial({
      color: 0x252b32,
      roughness: 0.42,
      metalness: 0.72,
    });

    const startTex = createBannerTexture('PASSO SERA', 'START · 1,800 M');
    const finishTex = createBannerTexture('PUNTA STELLA', 'FINISH · 24.0 KM');
    const checkerTex = createCheckerTexture();
    this.textures.push(startTex, finishTex, checkerTex);

    this.startBannerMat = new THREE.MeshBasicMaterial({ map: startTex });
    this.finishBannerMat = new THREE.MeshBasicMaterial({ map: finishTex });
    this.checkerMat = new THREE.MeshStandardMaterial({
      map: checkerTex,
      roughness: 0.68,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });

    this.materials.push(
      this.asphaltMat,
      this.yellowMat,
      this.whiteMat,
      this.curbMat,
      this.gravelMat,
      this.wornEdgeMat,
      this.railMat,
      this.whiteRailMat,
      this.bollardMat,
      this.crowdBarrierMat,
      this.woodFenceMat,
      this.reflectorMat,
      this.potholeMat,
      this.patchMat,
      this.jointMat,
      this.tunnelMat,
      this.tunnelLightMat,
      this.barrierStripeMat,
      this.gantrySteelMat,
      this.startBannerMat,
      this.finishBannerMat,
      this.checkerMat
    );

    this.ensureChunksAround(0, 0, 8);
  }

  /**
   * Smoothly transitions tarmac between dry asphalt and wet rain-slicked puddles
   * with strong sky/environment reflections.
   */
  public setWetness(wetFactor: number): void {
    const w = THREE.MathUtils.clamp(wetFactor, 0, 1);
    this.asphaltMat.roughness = THREE.MathUtils.lerp(0.82, 0.14, w);
    this.asphaltMat.metalness = THREE.MathUtils.lerp(0.06, 0.28, w);
    this.asphaltMat.envMapIntensity = THREE.MathUtils.lerp(1.22, 2.35, w);
    const tint = THREE.MathUtils.lerp(1.0, 0.62, w);
    this.asphaltMat.color.setRGB(tint, tint, tint);
    this.asphaltMat.normalScale.setScalar(THREE.MathUtils.lerp(0.35, 0.18, w));
  }

  public ensureChunksAround(centerIndex: number, behind = 3, ahead = 8): void {
    const clampedCenter = THREE.MathUtils.clamp(centerIndex, 0, MAX_CHUNK_INDEX);
    const minBuild = Math.max(0, clampedCenter - behind);
    const maxBuild = Math.min(MAX_CHUNK_INDEX, clampedCenter + ahead);
    const minKeep = Math.max(0, minBuild - 1);
    const maxKeep = Math.min(MAX_CHUNK_INDEX, maxBuild + 1);

    for (let idx = minBuild; idx <= maxBuild; idx++) {
      if (!this.chunks.has(idx)) {
        const res = this.buildChunk(idx);
        this.chunks.set(idx, res);
        this.scene.add(res.group);
      }
    }

    for (const [key, res] of this.chunks.entries()) {
      if (key < minKeep || key > maxKeep) {
        this.scene.remove(res.group);
        for (const geo of res.geometries) geo.dispose();
        this.chunks.delete(key);
      }
    }
  }

  private buildChunk(chunkIndex: number): RoadChunkResources {
    const splineChunk = this.spline.getChunk(chunkIndex);
    const group = new THREE.Group();
    const geometries: THREE.BufferGeometry[] = [];

    // 1. Main asphalt ribbon
    const roadGeo = buildChunkRibbon(splineChunk, (w) => -w, (w) => w, 0, 10);
    geometries.push(roadGeo);
    const roadMesh = new THREE.Mesh(roadGeo, this.asphaltMat);
    roadMesh.receiveShadow = true;
    group.add(roadMesh);

    // 2. Weathered double-yellow center & white shoulder markings
    const yL = buildChunkRibbon(splineChunk, () => -0.23, () => -0.09, 0.015, 20);
    const yR = buildChunkRibbon(splineChunk, () => 0.09, () => 0.23, 0.015, 20);
    const sL = buildChunkRibbon(splineChunk, (w) => -w + 0.50, (w) => -w + 0.68, 0.015, 20);
    const sR = buildChunkRibbon(splineChunk, (w) => w - 0.68, (w) => w - 0.50, 0.015, 20);
    geometries.push(yL, yR, sL, sR);
    for (const geo of [yL, yR]) {
      const m = new THREE.Mesh(geo, this.yellowMat);
      m.receiveShadow = true;
      group.add(m);
    }
    for (const geo of [sL, sR]) {
      const m = new THREE.Mesh(geo, this.whiteMat);
      m.receiveShadow = true;
      group.add(m);
    }

    // 3. Worn dusty asphalt edge strips
    const wL = buildChunkRibbon(splineChunk, (w) => -w, (w) => -w + 0.45, 0.008, 12);
    const wR = buildChunkRibbon(splineChunk, (w) => w - 0.45, (w) => w, 0.008, 12);
    geometries.push(wL, wR);
    for (const geo of [wL, wR]) {
      const m = new THREE.Mesh(geo, this.wornEdgeMat);
      m.receiveShadow = true;
      group.add(m);
    }

    // 4. Left/Ocean concrete curb apron + Right/Inland gravel/dust transition shoulder
    const leftCurbGeo = buildChunkCurb(
      splineChunk,
      (w) => -(w + CURB_OUTER_OFFSET + 0.15),
      (w) => -w,
      0.15
    );
    const gravelVergeGeo = buildChunkRibbon(
      splineChunk,
      (w) => w - 0.05,
      (w) => w + INLAND_VERGE_WIDTH,
      -0.02,
      6
    );
    geometries.push(leftCurbGeo, gravelVergeGeo);

    const leftCurb = new THREE.Mesh(leftCurbGeo, this.curbMat);
    leftCurb.receiveShadow = true;
    leftCurb.castShadow = true;

    const gravelVerge = new THREE.Mesh(gravelVergeGeo, this.gravelMat);
    gravelVerge.receiveShadow = true;
    group.add(leftCurb, gravelVerge);

    // 5. Left/Ocean Guardrail (white coastal rail in Stage 5, timber in Lake/Town, steel elsewhere)
    const midSample = splineChunk.samples[Math.floor(splineChunk.samples.length * 0.5)];
    const isTimberFence =
      midSample.routeBiome === 'alpine_lake' || midSample.routeBiome === 'coastal_town';
    const isWhiteCoastRail = midSample.routeBiome === 'coastal_cliff';

    if (isTimberFence) {
      this.addBeachTimberFence(splineChunk, group);
    } else {
      const railGeo = buildChunkWBeamGuardrail(splineChunk, 0.64);
      geometries.push(railGeo);
      const railMesh = new THREE.Mesh(railGeo, isWhiteCoastRail ? this.whiteRailMat : this.railMat);
      railMesh.castShadow = true;
      railMesh.receiveShadow = true;
      group.add(railMesh);
      this.addGuardrailPostsAndReflectors(splineChunk, group);
    }

    // 5b. Stone roadside bollards (Lakeside / Pine Forest / High Pass / Vineyards)
    if (
      midSample.routeBiome === 'alpine_lake' ||
      midSample.routeBiome === 'alpine_forest' ||
      midSample.routeBiome === 'high_pass' ||
      midSample.routeBiome === 'vineyards'
    ) {
      this.addStoneBollards(splineChunk, group, geometries);
    }

    // 6. Potholes, tar patches & expansion joints inside this chunk
    this.addChunkBumps(splineChunk, group);

    // 7. Arched concrete mountain tunnel in Stage 3 (Passo Sera)
    if (splineChunk.samples.some((s) => s.inTunnel)) {
      this.addTunnelArch(splineChunk, group, geometries);
    }

    // 8. Solid start barrier & gantry (s = 0)
    if (chunkIndex === 0) {
      this.addEndBarrierAndGantry(0, false, group, geometries);
    }

    // 9. Solid finish barrier, checkered strip & gantry (s = 24000)
    if (chunkIndex === MAX_CHUNK_INDEX) {
      this.addEndBarrierAndGantry(ROUTE_LENGTH, true, group, geometries);
    }

    return { group, geometries };
  }

  private addTunnelArch(
    splineChunk: SplineChunk,
    group: THREE.Group,
    geometries: THREE.BufferGeometry[]
  ): void {
    const tunnelSamples = splineChunk.samples.filter((s) => s.inTunnel);
    if (tunnelSamples.length < 2) return;

    const archSegs = 12;
    const rings = tunnelSamples.length - 1;
    const positions = new Float32Array((rings + 1) * (archSegs + 1) * 3);
    const indices: number[] = [];
    const pt = new THREE.Vector3();

    for (let i = 0; i <= rings; i++) {
      const s = tunnelSamples[i];
      const rx = s.roadHalfWidth + 1.45;
      const ry = 6.2;
      for (let j = 0; j <= archSegs; j++) {
        const theta = (j / archSegs) * Math.PI; // 0 (right) -> PI (left)
        const lx = Math.cos(theta) * rx;
        const ly = Math.sin(theta) * ry;
        pt.copy(s.position).addScaledVector(s.right, lx).addScaledVector(s.normal, ly);
        const idx = (i * (archSegs + 1) + j) * 3;
        positions[idx] = pt.x;
        positions[idx + 1] = pt.y;
        positions[idx + 2] = pt.z;
      }
    }

    for (let i = 0; i < rings; i++) {
      const b0 = i * (archSegs + 1);
      const b1 = (i + 1) * (archSegs + 1);
      for (let j = 0; j < archSegs; j++) {
        indices.push(b0 + j, b1 + j, b0 + j + 1, b0 + j + 1, b1 + j, b1 + j + 1);
      }
    }

    const archGeo = new THREE.BufferGeometry();
    archGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    archGeo.setIndex(indices);
    archGeo.computeVertexNormals();
    geometries.push(archGeo);
    const archMesh = new THREE.Mesh(archGeo, this.tunnelMat);
    archMesh.castShadow = true;
    archMesh.receiveShadow = true;
    group.add(archMesh);

    // Overhead warm amber tunnel light strips every 20m
    const stripGeo = new THREE.BoxGeometry(2.4, 0.14, 0.45);
    geometries.push(stripGeo);
    const lightPositions: THREE.Vector3[] = [];
    const lightQuats: THREE.Quaternion[] = [];
    const basis = new THREE.Matrix4();
    const negTan = new THREE.Vector3();
    for (let i = 0; i < tunnelSamples.length; i += 4) {
      const s = tunnelSamples[i];
      negTan.copy(s.tangent).negate();
      basis.makeBasis(s.right, s.normal, negTan);
      lightQuats.push(new THREE.Quaternion().setFromRotationMatrix(basis));
      lightPositions.push(s.position.clone().addScaledVector(s.normal, 5.75));
    }
    if (lightPositions.length > 0) {
      const lightInst = new THREE.InstancedMesh(stripGeo, this.tunnelLightMat, lightPositions.length);
      const mat4 = new THREE.Matrix4();
      const scale = new THREE.Vector3(1, 1, 1);
      for (let i = 0; i < lightPositions.length; i++) {
        mat4.compose(lightPositions[i], lightQuats[i], scale);
        lightInst.setMatrixAt(i, mat4);
      }
      lightInst.instanceMatrix.needsUpdate = true;
      group.add(lightInst);
    }

    // Stone tunnel portals framing exact tunnel entry/exit
    const addPortalIfInChunk = (dist: number) => {
      if (dist < splineChunk.startDistance || dist > splineChunk.endDistance) return;
      const p = new THREE.Vector3();
      const t = new THREE.Vector3();
      const r = new THREE.Vector3();
      const n = new THREE.Vector3();
      const s = this.spline.sampleAtDistance(dist, p, t, r, n);
      const portal = new THREE.Group();
      const negT = t.clone().negate();
      portal.position.copy(p);
      portal.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(r, n, negT));

      const archGeo = new THREE.TorusGeometry(s.roadHalfWidth + 1.3, 1.35, 8, 18, Math.PI);
      const wallColGeo = new THREE.BoxGeometry(2.6, 8.2, 2.2);
      geometries.push(archGeo, wallColGeo);

      const arch = new THREE.Mesh(archGeo, this.curbMat);
      arch.castShadow = true;
      arch.receiveShadow = true;
      const pL = new THREE.Mesh(wallColGeo, this.curbMat);
      pL.position.set(-(s.roadHalfWidth + 2.1), 4.1, 0);
      const pR = new THREE.Mesh(wallColGeo, this.curbMat);
      pR.position.set(s.roadHalfWidth + 2.1, 4.1, 0);
      portal.add(arch, pL, pR);
      group.add(portal);
    };
    addPortalIfInChunk(TUNNEL_START);
    addPortalIfInChunk(TUNNEL_END);
  }

  private addStoneBollards(
    splineChunk: SplineChunk,
    group: THREE.Group,
    geometries: THREE.BufferGeometry[]
  ): void {
    const spacing = 36;
    const count = Math.floor(CHUNK_LENGTH / spacing);
    if (count <= 0) return;

    const bolGeo = new THREE.CylinderGeometry(0.18, 0.24, 0.78, 6);
    bolGeo.translate(0, 0.39, 0);
    geometries.push(bolGeo);
    const inst = new THREE.InstancedMesh(bolGeo, this.bollardMat, count);
    inst.castShadow = true;

    const pos = new THREE.Vector3();
    const tan = new THREE.Vector3();
    const right = new THREE.Vector3();
    const norm = new THREE.Vector3();
    const mat4 = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3(1, 1, 1);

    let placed = 0;
    for (let i = 0; i < count; i++) {
      const dist = splineChunk.startDistance + i * spacing + 14;
      const s = this.spline.sampleAtDistance(dist, pos, tan, right, norm);
      if (s.inTunnel) continue;
      pos.addScaledVector(right, s.roadHalfWidth + 0.65);
      mat4.compose(pos, quat, scale);
      inst.setMatrixAt(placed++, mat4);
    }
    inst.count = placed;
    inst.instanceMatrix.needsUpdate = true;
    group.add(inst);
  }

  private addEndBarrierAndGantry(
    distance: number,
    isFinish: boolean,
    group: THREE.Group,
    geometries: THREE.BufferGeometry[]
  ): void {
    const pos = new THREE.Vector3();
    const tan = new THREE.Vector3();
    const right = new THREE.Vector3();
    const norm = new THREE.Vector3();
    const sample = this.spline.sampleAtDistance(distance, pos, tan, right, norm);

    const anchor = new THREE.Group();
    const negTan = tan.clone().negate();
    const basis = new THREE.Matrix4().makeBasis(right, norm, negTan);
    anchor.position.copy(pos);
    anchor.quaternion.setFromRotationMatrix(basis);

    const fullWidth = sample.roadHalfWidth * 2 + 1.8;

    // Solid red/white striped concrete barrier wall at exact end of route
    const wallGeo = new THREE.BoxGeometry(fullWidth, 1.35, 0.9);
    geometries.push(wallGeo);
    const wall = new THREE.Mesh(wallGeo, this.barrierStripeMat);
    wall.position.set(0, 0.675, isFinish ? -0.5 : 0.5);
    wall.castShadow = true;
    wall.receiveShadow = true;
    anchor.add(wall);

    // Overhead gantry arch
    const colGeo = new THREE.BoxGeometry(0.45, 7.2, 0.45);
    const beamGeo = new THREE.BoxGeometry(fullWidth + 0.6, 0.55, 0.55);
    const boardGeo = new THREE.PlaneGeometry(Math.min(12.5, fullWidth - 1.2), 2.1);
    geometries.push(colGeo, beamGeo, boardGeo);

    const colL = new THREE.Mesh(colGeo, this.gantrySteelMat);
    colL.position.set(-sample.roadHalfWidth - 0.65, 3.6, 0);
    colL.castShadow = true;
    const colR = new THREE.Mesh(colGeo, this.gantrySteelMat);
    colR.position.set(sample.roadHalfWidth + 0.65, 3.6, 0);
    colR.castShadow = true;
    const beam = new THREE.Mesh(beamGeo, this.gantrySteelMat);
    beam.position.set(0, 7.0, 0);
    beam.castShadow = true;

    const bannerMat = isFinish ? this.finishBannerMat : this.startBannerMat;
    const boardFront = new THREE.Mesh(boardGeo, bannerMat);
    boardFront.position.set(0, 6.2, 0.3);
    const boardBack = new THREE.Mesh(boardGeo, bannerMat);
    boardBack.position.set(0, 6.2, -0.3);
    boardBack.rotation.y = Math.PI;
    anchor.add(colL, colR, beam, boardFront, boardBack);

    if (isFinish) {
      const stripGeo = new THREE.PlaneGeometry(sample.roadHalfWidth * 2 - 0.8, 3.4);
      stripGeo.rotateX(-Math.PI / 2);
      geometries.push(stripGeo);
      const checker = new THREE.Mesh(stripGeo, this.checkerMat);
      checker.position.set(0, 0.03, 14.0);
      anchor.add(checker);

      // Crowd barriers lining both sides of Punta Stella finish chute
      const barGeo = new THREE.BoxGeometry(0.12, 1.05, 2.8);
      geometries.push(barGeo);
      const barCount = 16;
      const barInst = new THREE.InstancedMesh(barGeo, this.crowdBarrierMat, barCount * 2);
      const m4 = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const sc = new THREE.Vector3(1, 1, 1);
      const vp = new THREE.Vector3();
      for (let i = 0; i < barCount; i++) {
        const z = 4 + i * 3.1;
        vp.set(-(sample.roadHalfWidth - 0.25), 0.525, z);
        barInst.setMatrixAt(i * 2, m4.compose(vp, q, sc));
        vp.set(sample.roadHalfWidth - 0.25, 0.525, z);
        barInst.setMatrixAt(i * 2 + 1, m4.compose(vp, q, sc));
      }
      barInst.instanceMatrix.needsUpdate = true;
      anchor.add(barInst);
    }

    group.add(anchor);
  }

  private addGuardrailPostsAndReflectors(splineChunk: SplineChunk, group: THREE.Group): void {
    const postSpacing = 12.5;
    const count = Math.floor(CHUNK_LENGTH / postSpacing);

    const postInst = new THREE.InstancedMesh(this.postGeo, this.railMat, count);
    const reflectorCount = Math.floor(CHUNK_LENGTH / 25);
    const refInst = new THREE.InstancedMesh(this.reflectorGeo, this.reflectorMat, reflectorCount);
    postInst.castShadow = true;
    postInst.receiveShadow = true;

    const pos = new THREE.Vector3();
    const tan = new THREE.Vector3();
    const negTan = new THREE.Vector3();
    const right = new THREE.Vector3();
    const norm = new THREE.Vector3();
    const basis = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3(1, 1, 1);
    const worldPos = new THREE.Vector3();
    const mat4 = new THREE.Matrix4();

    let refIdx = 0;
    for (let i = 0; i < count; i++) {
      const dist = splineChunk.startDistance + i * postSpacing + 4;
      const sample = this.spline.sampleAtDistance(dist, pos, tan, right, norm);

      negTan.copy(tan).negate();
      basis.makeBasis(right, norm, negTan);
      quat.setFromRotationMatrix(basis);

      const railOffset = -(sample.roadHalfWidth + 0.34);
      worldPos.copy(pos).addScaledVector(right, railOffset - 0.08).addScaledVector(norm, 0.36);
      mat4.compose(worldPos, quat, scale);
      postInst.setMatrixAt(i, mat4);

      // Reflectors every 25m
      if (i % 2 === 0 && refIdx < reflectorCount) {
        worldPos.copy(pos).addScaledVector(right, railOffset + 0.02).addScaledVector(norm, 0.80);
        mat4.compose(worldPos, quat, scale);
        refInst.setMatrixAt(refIdx++, mat4);
      }
    }

    postInst.instanceMatrix.needsUpdate = true;
    refInst.instanceMatrix.needsUpdate = true;
    group.add(postInst, refInst);
  }

  private addBeachTimberFence(splineChunk: SplineChunk, group: THREE.Group): void {
    const spacing = 4.2;
    const count = Math.floor(CHUNK_LENGTH / spacing);
    const refCount = Math.floor(CHUNK_LENGTH / 25);

    const postInst = new THREE.InstancedMesh(this.woodPostGeo, this.woodFenceMat, count);
    const beamInst = new THREE.InstancedMesh(this.woodBeamGeo, this.woodFenceMat, count);
    const refInst = new THREE.InstancedMesh(this.reflectorGeo, this.reflectorMat, refCount);
    postInst.castShadow = true;
    beamInst.castShadow = true;

    const pos = new THREE.Vector3();
    const tan = new THREE.Vector3();
    const negTan = new THREE.Vector3();
    const right = new THREE.Vector3();
    const norm = new THREE.Vector3();
    const basis = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3(1, 1, 1);
    const worldPos = new THREE.Vector3();
    const mat4 = new THREE.Matrix4();

    let refIdx = 0;
    for (let i = 0; i < count; i++) {
      const dist = splineChunk.startDistance + i * spacing + 2.0;
      const sample = this.spline.sampleAtDistance(dist, pos, tan, right, norm);

      negTan.copy(tan).negate();
      basis.makeBasis(right, norm, negTan);
      quat.setFromRotationMatrix(basis);

      const fenceLat = -(sample.roadHalfWidth + 0.42);
      worldPos.copy(pos).addScaledVector(right, fenceLat).addScaledVector(norm, 0.36);
      mat4.compose(worldPos, quat, scale);
      postInst.setMatrixAt(i, mat4);

      worldPos.copy(pos).addScaledVector(right, fenceLat).addScaledVector(norm, 0.62);
      mat4.compose(worldPos, quat, scale);
      beamInst.setMatrixAt(i, mat4);

      if (i % 6 === 0 && refIdx < refCount) {
        worldPos.copy(pos).addScaledVector(right, fenceLat + 0.06).addScaledVector(norm, 0.84);
        mat4.compose(worldPos, quat, scale);
        refInst.setMatrixAt(refIdx++, mat4);
      }
    }

    postInst.instanceMatrix.needsUpdate = true;
    beamInst.instanceMatrix.needsUpdate = true;
    refInst.instanceMatrix.needsUpdate = true;
    group.add(postInst, beamInst, refInst);
  }

  private addChunkBumps(splineChunk: SplineChunk, group: THREE.Group): void {
    const potholes = splineChunk.bumps.filter((b) => b.kind === 'pothole');
    const patches = splineChunk.bumps.filter((b) => b.kind === 'patch');
    const joints = splineChunk.bumps.filter((b) => b.kind === 'joint');

    const pos = new THREE.Vector3();
    const tan = new THREE.Vector3();
    const negTan = new THREE.Vector3();
    const right = new THREE.Vector3();
    const norm = new THREE.Vector3();
    const basis = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const mat4 = new THREE.Matrix4();

    if (potholes.length > 0) {
      const inst = new THREE.InstancedMesh(this.holeGeo, this.potholeMat, potholes.length);
      for (let i = 0; i < potholes.length; i++) {
        const f = potholes[i];
        this.spline.sampleAtDistance(f.distance, pos, tan, right, norm);
        negTan.copy(tan).negate();
        basis.makeBasis(right, norm, negTan);
        quat.setFromRotationMatrix(basis);
        pos.addScaledVector(right, f.lateralOffset).addScaledVector(norm, 0.02);
        scale.set(f.radiusX, 1, f.radiusZ);
        mat4.compose(pos, quat, scale);
        inst.setMatrixAt(i, mat4);
      }
      inst.instanceMatrix.needsUpdate = true;
      group.add(inst);
    }

    if (patches.length > 0) {
      const inst = new THREE.InstancedMesh(this.holeGeo, this.patchMat, patches.length);
      for (let i = 0; i < patches.length; i++) {
        const f = patches[i];
        this.spline.sampleAtDistance(f.distance, pos, tan, right, norm);
        negTan.copy(tan).negate();
        basis.makeBasis(right, norm, negTan);
        quat.setFromRotationMatrix(basis);
        pos.addScaledVector(right, f.lateralOffset).addScaledVector(norm, 0.018);
        scale.set(f.radiusX * 1.15, 1, f.radiusZ * 1.15);
        mat4.compose(pos, quat, scale);
        inst.setMatrixAt(i, mat4);
      }
      inst.instanceMatrix.needsUpdate = true;
      group.add(inst);
    }

    if (joints.length > 0) {
      const inst = new THREE.InstancedMesh(this.jointGeo, this.jointMat, joints.length);
      scale.set(1, 1, 1);
      for (let i = 0; i < joints.length; i++) {
        const f = joints[i];
        this.spline.sampleAtDistance(f.distance, pos, tan, right, norm);
        negTan.copy(tan).negate();
        basis.makeBasis(right, norm, negTan);
        quat.setFromRotationMatrix(basis);
        pos.addScaledVector(norm, 0.015);
        mat4.compose(pos, quat, scale);
        inst.setMatrixAt(i, mat4);
      }
      inst.instanceMatrix.needsUpdate = true;
      group.add(inst);
    }
  }

  public dispose(): void {
    for (const res of this.chunks.values()) {
      this.scene.remove(res.group);
      for (const geo of res.geometries) geo.dispose();
    }
    this.chunks.clear();

    this.postGeo.dispose();
    this.reflectorGeo.dispose();
    this.woodPostGeo.dispose();
    this.woodBeamGeo.dispose();
    this.holeGeo.dispose();
    this.jointGeo.dispose();

    disposePBRTextureSet(this.asphaltPBR);
    for (const mat of this.materials) mat.dispose();
    for (const tex of this.textures) tex.dispose();
  }
}

function buildChunkRibbon(
  chunk: SplineChunk,
  leftFn: (hw: number) => number,
  rightFn: (hw: number) => number,
  heightOffset: number,
  uvRepeatMeters: number
): THREE.BufferGeometry {
  const rings = chunk.samples.length - 1;
  const vertexCount = (rings + 1) * 2;
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const indices: number[] = [];

  const pt = new THREE.Vector3();

  for (let i = 0; i <= rings; i++) {
    const s = chunk.samples[i];
    const hw = s.roadHalfWidth;
    const vCoord = s.distance / uvRepeatMeters;

    pt.copy(s.position).addScaledVector(s.right, leftFn(hw)).addScaledVector(s.normal, heightOffset);
    const v0 = i * 2;
    positions[v0 * 3] = pt.x;
    positions[v0 * 3 + 1] = pt.y;
    positions[v0 * 3 + 2] = pt.z;
    normals[v0 * 3] = s.normal.x;
    normals[v0 * 3 + 1] = s.normal.y;
    normals[v0 * 3 + 2] = s.normal.z;
    uvs[v0 * 2] = 0;
    uvs[v0 * 2 + 1] = vCoord;

    pt.copy(s.position).addScaledVector(s.right, rightFn(hw)).addScaledVector(s.normal, heightOffset);
    const v1 = v0 + 1;
    positions[v1 * 3] = pt.x;
    positions[v1 * 3 + 1] = pt.y;
    positions[v1 * 3 + 2] = pt.z;
    normals[v1 * 3] = s.normal.x;
    normals[v1 * 3 + 1] = s.normal.y;
    normals[v1 * 3 + 2] = s.normal.z;
    uvs[v1 * 2] = 1;
    uvs[v1 * 2 + 1] = vCoord;
  }

  for (let i = 0; i < rings; i++) {
    const v0 = i * 2;
    indices.push(v0, v0 + 1, v0 + 2, v0 + 1, v0 + 3, v0 + 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

function buildChunkCurb(
  chunk: SplineChunk,
  innerFn: (hw: number) => number,
  outerFn: (hw: number) => number,
  height: number
): THREE.BufferGeometry {
  const rings = chunk.samples.length - 1;
  const pLen = 4;
  const positions = new Float32Array((rings + 1) * pLen * 3);
  const indices: number[] = [];
  const pt = new THREE.Vector3();

  for (let i = 0; i <= rings; i++) {
    const s = chunk.samples[i];
    const inn = innerFn(s.roadHalfWidth);
    const out = outerFn(s.roadHalfWidth);
    const pts: [number, number][] = [
      [inn, -0.06],
      [inn + (out - inn) * 0.12, height],
      [out - (out - inn) * 0.12, height],
      [out, -0.06],
    ];
    for (let j = 0; j < pLen; j++) {
      pt.copy(s.position).addScaledVector(s.right, pts[j][0]).addScaledVector(s.normal, pts[j][1]);
      const idx = (i * pLen + j) * 3;
      positions[idx] = pt.x;
      positions[idx + 1] = pt.y;
      positions[idx + 2] = pt.z;
    }
  }

  for (let i = 0; i < rings; i++) {
    const b0 = i * pLen;
    const b1 = (i + 1) * pLen;
    for (let j = 0; j < pLen - 1; j++) {
      indices.push(b0 + j, b0 + j + 1, b1 + j, b0 + j + 1, b1 + j + 1, b1 + j);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildChunkWBeamGuardrail(chunk: SplineChunk, centerHeight: number): THREE.BufferGeometry {
  const rings = chunk.samples.length - 1;
  const pLen = 7;
  const positions = new Float32Array((rings + 1) * pLen * 3);
  const indices: number[] = [];
  const pt = new THREE.Vector3();

  for (let i = 0; i <= rings; i++) {
    const s = chunk.samples[i];
    const lat = -(s.roadHalfWidth + 0.34);

    // W-beam face oriented toward road (+right)
    const profile: [number, number][] = [
      [lat - 0.04, centerHeight + 0.16],
      [lat + 0.06, centerHeight + 0.10],
      [lat - 0.02, centerHeight],
      [lat + 0.06, centerHeight - 0.10],
      [lat - 0.04, centerHeight - 0.16],
      [lat - 0.07, centerHeight - 0.14],
      [lat - 0.07, centerHeight + 0.14],
    ];

    for (let j = 0; j < pLen; j++) {
      pt.copy(s.position).addScaledVector(s.right, profile[j][0]).addScaledVector(s.normal, profile[j][1]);
      const idx = (i * pLen + j) * 3;
      positions[idx] = pt.x;
      positions[idx + 1] = pt.y;
      positions[idx + 2] = pt.z;
    }
  }

  for (let i = 0; i < rings; i++) {
    const b0 = i * pLen;
    const b1 = (i + 1) * pLen;
    for (let j = 0; j < pLen - 1; j++) {
      indices.push(b0 + j, b1 + j, b0 + j + 1, b0 + j + 1, b1 + j, b1 + j + 1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createGravelShoulderTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const d = img.data;

  for (let i = 0; i < size * size; i++) {
    const n = Math.sin(i * 12.9898) * 43758.5453;
    const r = n - Math.floor(n);
    const v = 122 + (r - 0.5) * 48;
    const p = i * 4;
    d[p] = v + 10;
    d[p + 1] = v;
    d[p + 2] = v - 14;
    d[p + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createPotholeCrackTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 56);
  grad.addColorStop(0.0, 'rgba(18, 17, 16, 0.92)');
  grad.addColorStop(0.42, 'rgba(34, 31, 28, 0.72)');
  grad.addColorStop(0.75, 'rgba(58, 52, 46, 0.25)');
  grad.addColorStop(1.0, 'rgba(58, 52, 46, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(12, 11, 10, 0.78)';
  ctx.lineWidth = 2;
  for (let a = 0; a < 7; a++) {
    const ang = (a / 7) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(64, 64);
    ctx.lineTo(64 + Math.cos(ang) * 48, 64 + Math.sin(ang) * 44);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createBarrierStripeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#d9d6cf';
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = '#c8342b';
  for (let x = -64; x < 320; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 32, 0);
    ctx.lineTo(x + 12, 64);
    ctx.lineTo(x - 20, 64);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(4, 1);
  tex.needsUpdate = true;
  return tex;
}

function createBannerTexture(title: string, subtitle: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#15191f';
  ctx.fillRect(0, 0, 512, 96);
  ctx.strokeStyle = '#ffcb8c';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 504, 88);
  ctx.fillStyle = '#fff5e6';
  ctx.font = 'bold 40px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 256, 36);
  ctx.fillStyle = '#ffcb8c';
  ctx.font = '600 18px system-ui, sans-serif';
  ctx.fillText(subtitle, 256, 70);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createCheckerTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const size = 16;
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 16; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? '#f0ede6' : '#181b1f';
      ctx.fillRect(x * size, y * size, size, size);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
