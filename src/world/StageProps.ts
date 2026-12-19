import * as THREE from 'three';
import { HighwaySpline, LAKE_WATER_Y, SplineChunk } from './HighwaySpline';
import { Terrain, TerrainSurfaceSample } from './Terrain';

const PASTEL_TOWN_COLORS = [0xe8b5a0, 0xf2dfc4, 0xd8c2b0, 0x9fc2d6, 0xecd49a, 0xe0a89b];
const VINEYARD_WALL_COLORS = [0xe3d5bc, 0xd9c2a3, 0xceb392, 0xe8dfd0];

/**
 * Art-directed per-stage instanced landmark & hero props for Passo Sera:
 * - Stage 1 (Lakeside): alpine chalets, wooden lakeside jetty, lake reeds
 * - Stage 2 (Pine Forest): additive golden sun-shaft cones through the canopy
 * - Stage 4 (Vineyards): terraced vineyard row hedges, 4-variant terracotta village houses, church tower
 * - Stage 5 (Coastal Cliffs): agave rosettes along limestone ledges
 * - Stage 6 (Seaside Town): pastel Mediterranean buildings, moored harbor sailboats
 * All meshes share pre-allocated geometries/materials across chunks to keep draw calls low.
 */
export class StageProps {
  private readonly spline: HighwaySpline;
  private readonly terrain: Terrain;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  // Stage 1: Chalets, Jetty, Reeds
  private readonly chaletWallGeo: THREE.BufferGeometry;
  private readonly chaletRoofGeo: THREE.BufferGeometry;
  private readonly chaletWallMat: THREE.MeshStandardMaterial;
  private readonly chaletRoofMat: THREE.MeshStandardMaterial;
  private readonly jettyDeckGeo: THREE.BufferGeometry;
  private readonly jettyPostGeo: THREE.BufferGeometry;
  private readonly woodMat: THREE.MeshStandardMaterial;
  private readonly reedGeo: THREE.BufferGeometry;
  private readonly reedMat: THREE.MeshStandardMaterial;

  // Stage 2: Sun Shafts (cheap additive cones)
  private readonly shaftGeo: THREE.BufferGeometry;
  private readonly shaftMat: THREE.MeshBasicMaterial;

  // Stage 4: Vineyard Rows, Terracotta Village Houses, Church Tower
  private readonly vineRowGeo: THREE.BufferGeometry;
  private readonly vineRowMat: THREE.MeshStandardMaterial;
  private readonly houseWallGeo: THREE.BufferGeometry;
  private readonly houseRoofGeo: THREE.BufferGeometry;
  private readonly houseWallMat: THREE.MeshStandardMaterial;
  private readonly houseRoofMat: THREE.MeshStandardMaterial;
  private readonly towerGeo: THREE.BufferGeometry;
  private readonly towerSpireGeo: THREE.BufferGeometry;

  // Stage 5: Agaves
  private readonly agaveGeo: THREE.BufferGeometry;
  private readonly agaveMat: THREE.MeshStandardMaterial;

  // Stage 6: Pastel Town Buildings, Harbor Sailboats
  private readonly townWallGeo: THREE.BufferGeometry;
  private readonly townRoofGeo: THREE.BufferGeometry;
  private readonly townWallMat: THREE.MeshStandardMaterial;
  private readonly boatHullGeo: THREE.BufferGeometry;
  private readonly boatMastGeo: THREE.BufferGeometry;
  private readonly boatSailGeo: THREE.BufferGeometry;
  private readonly boatHullMat: THREE.MeshStandardMaterial;
  private readonly boatSailMat: THREE.MeshStandardMaterial;

  constructor(spline: HighwaySpline, terrain: Terrain) {
    this.spline = spline;
    this.terrain = terrain;

    // 1. Alpine chalet (timber walls + pitched overhanging roof)
    this.chaletWallGeo = new THREE.BoxGeometry(8.2, 4.8, 6.4);
    this.chaletWallGeo.translate(0, 2.4, 0);
    this.chaletRoofGeo = new THREE.ConeGeometry(6.8, 3.0, 4);
    this.chaletRoofGeo.rotateY(Math.PI / 4);
    this.chaletRoofGeo.scale(1.05, 1.0, 0.85);
    this.chaletRoofGeo.translate(0, 6.2, 0);
    this.chaletWallMat = new THREE.MeshStandardMaterial({ color: 0x8b6747, roughness: 0.88 });
    this.chaletRoofMat = new THREE.MeshStandardMaterial({ color: 0x3b3532, roughness: 0.92 });

    // Wooden jetty
    this.jettyDeckGeo = new THREE.BoxGeometry(16.0, 0.35, 3.2);
    this.jettyPostGeo = new THREE.CylinderGeometry(0.18, 0.2, 3.6, 6);
    this.woodMat = new THREE.MeshStandardMaterial({ color: 0x6e533c, roughness: 0.9 });

    // Lake reeds
    this.reedGeo = createReedClusterGeometry();
    this.reedMat = new THREE.MeshStandardMaterial({
      color: 0x6f7f48,
      roughness: 0.92,
      side: THREE.DoubleSide,
    });

    // 2. Additive sun shafts
    this.shaftGeo = new THREE.ConeGeometry(6.5, 42, 8, 1, true);
    this.shaftMat = new THREE.MeshBasicMaterial({
      color: 0xffe4ad,
      transparent: true,
      opacity: 0.055,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    // 4. Vineyards & village houses + church tower
    this.vineRowGeo = new THREE.BoxGeometry(1.1, 1.45, 14.0);
    this.vineRowGeo.translate(0, 0.72, 0);
    this.vineRowMat = new THREE.MeshStandardMaterial({ color: 0x4b6a2c, roughness: 0.94 });

    this.houseWallGeo = new THREE.BoxGeometry(1, 1, 1);
    this.houseWallGeo.translate(0, 0.5, 0);
    this.houseRoofGeo = new THREE.ConeGeometry(0.82, 0.5, 4);
    this.houseRoofGeo.rotateY(Math.PI / 4);
    this.houseRoofGeo.translate(0, 1.25, 0);
    this.houseWallMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88 });
    this.houseRoofMat = new THREE.MeshStandardMaterial({ color: 0xb6593a, roughness: 0.84 });

    this.towerGeo = new THREE.BoxGeometry(4.4, 19.0, 4.4);
    this.towerGeo.translate(0, 9.5, 0);
    this.towerSpireGeo = new THREE.ConeGeometry(3.4, 6.2, 4);
    this.towerSpireGeo.rotateY(Math.PI / 4);
    this.towerSpireGeo.translate(0, 22.1, 0);

    // 5. Agave rosettes
    this.agaveGeo = createAgaveGeometry();
    this.agaveMat = new THREE.MeshStandardMaterial({ color: 0x587a6b, roughness: 0.78 });

    // 6. Pastel coastal town buildings & harbor sailboats
    this.townWallGeo = new THREE.BoxGeometry(1, 1, 1);
    this.townWallGeo.translate(0, 0.5, 0);
    this.townRoofGeo = new THREE.BoxGeometry(1.06, 0.14, 1.06);
    this.townRoofGeo.translate(0, 1.07, 0);
    this.townWallMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82 });

    this.boatHullGeo = new THREE.BoxGeometry(2.6, 1.0, 7.6);
    this.boatHullGeo.translate(0, 0.35, 0);
    this.boatMastGeo = new THREE.CylinderGeometry(0.08, 0.12, 9.2, 6);
    this.boatMastGeo.translate(0, 5.0, 0.4);
    this.boatSailGeo = new THREE.ConeGeometry(2.2, 7.4, 3);
    this.boatSailGeo.scale(0.14, 1.0, 1.0);
    this.boatSailGeo.translate(0, 5.1, -0.5);
    this.boatHullMat = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.42 });
    this.boatSailMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.65,
      side: THREE.DoubleSide,
    });

    this.geometries.push(
      this.chaletWallGeo,
      this.chaletRoofGeo,
      this.jettyDeckGeo,
      this.jettyPostGeo,
      this.reedGeo,
      this.shaftGeo,
      this.vineRowGeo,
      this.houseWallGeo,
      this.houseRoofGeo,
      this.towerGeo,
      this.towerSpireGeo,
      this.agaveGeo,
      this.townWallGeo,
      this.townRoofGeo,
      this.boatHullGeo,
      this.boatMastGeo,
      this.boatSailGeo
    );

    this.materials.push(
      this.chaletWallMat,
      this.chaletRoofMat,
      this.woodMat,
      this.reedMat,
      this.shaftMat,
      this.vineRowMat,
      this.houseWallMat,
      this.houseRoofMat,
      this.agaveMat,
      this.townWallMat,
      this.boatHullMat,
      this.boatSailMat
    );
  }

  public populateChunk(chunkIndex: number, splineChunk: SplineChunk, group: THREE.Group): void {
    const midSample = splineChunk.samples[Math.floor(splineChunk.samples.length * 0.5)];
    const rw = midSample.routeBiomeWeights;

    const sample: TerrainSurfaceSample = {
      position: new THREE.Vector3(),
      normal: new THREE.Vector3(),
      slope: 0,
    };
    const mat4 = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const euler = new THREE.Euler();
    const scale = new THREE.Vector3(1, 1, 1);

    // === STAGE 1: Lakeside Chalets, Jetty & Reeds ===
    if (rw[0] > 0.25) {
      const chaletMats: THREE.Matrix4[] = [];
      for (let k = 0; k < 3; k++) {
        const h1 = hashIdx(chunkIndex * 19 + k, 11);
        const h2 = hashIdx(chunkIndex * 19 + k, 23);
        if (this.terrain.sampleInlandSurface(chunkIndex, 0.14 + h1 * 0.72, 0.08 + h2 * 0.18, sample)) {
          if (sample.slope < 0.34) {
            sample.position.y -= 0.6;
            euler.set(0, h1 * 6.28, 0);
            quat.setFromEuler(euler);
            scale.setScalar(0.88 + h2 * 0.26);
            chaletMats.push(new THREE.Matrix4().compose(sample.position, quat, scale));
          }
        }
      }
      if (chaletMats.length > 0) {
        emit(group, this.chaletWallGeo, this.chaletWallMat, chaletMats, null, true);
        emit(group, this.chaletRoofGeo, this.chaletRoofMat, chaletMats, null, true);
      }

      // Lake reeds hugging shore
      const reedMats: THREE.Matrix4[] = [];
      for (let k = 0; k < 18; k++) {
        const h1 = hashIdx(chunkIndex * 41 + k, 37);
        const h2 = hashIdx(chunkIndex * 41 + k, 53);
        if (this.terrain.sampleBeachAtOffset(chunkIndex, (k + h1 * 0.8) / 18, 6.0 + h2 * 14.0, sample)) {
          if (Math.abs(sample.position.y - LAKE_WATER_Y) < 1.8) {
            sample.position.y = LAKE_WATER_Y - 0.15;
            euler.set(0, h2 * 6.28, 0);
            quat.setFromEuler(euler);
            scale.setScalar(0.85 + h1 * 0.7);
            reedMats.push(new THREE.Matrix4().compose(sample.position, quat, scale));
          }
        }
      }
      if (reedMats.length > 0) {
        emit(group, this.reedGeo, this.reedMat, reedMats, null, false);
      }

      // Wooden jetty every 4th lakeside chunk
      if (chunkIndex % 4 === 1) {
        const p = new THREE.Vector3();
        const t = new THREE.Vector3();
        const r = new THREE.Vector3();
        const n = new THREE.Vector3();
        const s = this.spline.sampleAtDistance(splineChunk.startDistance + 125, p, t, r, n);
        const negT = t.clone().negate();
        quat.setFromRotationMatrix(new THREE.Matrix4().makeBasis(r, n, negT));
        p.addScaledVector(r, -(s.roadHalfWidth + 13.5));
        p.y = LAKE_WATER_Y + 0.55;
        const deck = new THREE.Mesh(this.jettyDeckGeo, this.woodMat);
        deck.position.copy(p);
        deck.quaternion.copy(quat);
        deck.castShadow = true;
        deck.receiveShadow = true;
        group.add(deck);

        const postMats: THREE.Matrix4[] = [];
        const postPos = new THREE.Vector3();
        scale.set(1, 1, 1);
        for (const side of [-1.3, 1.3]) {
          for (const along of [-6.0, 0.0, 6.0]) {
            postPos.copy(p).addScaledVector(r, along).addScaledVector(negT, side);
            postPos.y = LAKE_WATER_Y - 0.8;
            postMats.push(new THREE.Matrix4().compose(postPos, quat, scale));
          }
        }
        emit(group, this.jettyPostGeo, this.woodMat, postMats, null, true);
      }
    }

    // === STAGE 2: Pine Forest Sun Shafts ===
    if (rw[1] > 0.35) {
      const shaftMats: THREE.Matrix4[] = [];
      for (let k = 0; k < 3; k++) {
        const h1 = hashIdx(chunkIndex * 13 + k, 71);
        const h2 = hashIdx(chunkIndex * 13 + k, 89);
        const p = new THREE.Vector3();
        const t = new THREE.Vector3();
        const r = new THREE.Vector3();
        const n = new THREE.Vector3();
        this.spline.sampleAtDistance(splineChunk.startDistance + 35 + k * 78 + h1 * 22, p, t, r, n);
        p.addScaledVector(r, 8 + h2 * 14).addScaledVector(n, 16);
        euler.set(0.28, h1 * 0.4, 0.42);
        quat.setFromEuler(euler);
        scale.set(1.0 + h2 * 0.45, 1.0, 1.0 + h1 * 0.45);
        shaftMats.push(new THREE.Matrix4().compose(p, quat, scale));
      }
      if (shaftMats.length > 0) {
        emit(group, this.shaftGeo, this.shaftMat, shaftMats, null, false);
      }
    }

    // === STAGE 4: Terraced Vineyard Rows, 4-Variant Houses & Church Tower ===
    if (rw[3] > 0.25) {
      const vineMats: THREE.Matrix4[] = [];
      for (let k = 0; k < 24; k++) {
        const h1 = hashIdx(chunkIndex * 53 + k, 101);
        const h2 = hashIdx(chunkIndex * 53 + k, 113);
        const uRing = (k + h1 * 0.4) / 24;
        const uCol = 0.08 + h2 * 0.36;
        if (this.terrain.sampleInlandSurface(chunkIndex, uRing, uCol, sample) && sample.slope < 0.38) {
          sample.position.y -= 0.25;
          euler.set(0, (h1 - 0.5) * 0.2, 0);
          quat.setFromEuler(euler);
          scale.set(1.0, 0.9 + h2 * 0.3, 0.85 + h1 * 0.5);
          vineMats.push(new THREE.Matrix4().compose(sample.position, quat, scale));
        }
      }
      if (vineMats.length > 0) {
        emit(group, this.vineRowGeo, this.vineRowMat, vineMats, null, true);
      }

      // 4-variant terracotta-roof Italian village houses
      const houseMats: THREE.Matrix4[] = [];
      const houseCols: THREE.Color[] = [];
      for (let k = 0; k < 6; k++) {
        const h1 = hashIdx(chunkIndex * 29 + k, 137);
        const h2 = hashIdx(chunkIndex * 29 + k, 149);
        const variant = k % 4;
        const w = variant === 0 ? 7.5 : variant === 1 ? 10.5 : variant === 2 ? 6.2 : 9.0;
        const h = variant === 0 ? 5.8 : variant === 1 ? 7.2 : variant === 2 ? 8.6 : 5.2;
        const d = variant === 0 ? 6.4 : variant === 1 ? 7.8 : variant === 2 ? 6.0 : 9.4;

        if (this.terrain.sampleInlandSurface(chunkIndex, 0.1 + h1 * 0.8, 0.14 + h2 * 0.28, sample)) {
          if (sample.slope < 0.35) {
            sample.position.y -= 0.65;
            euler.set(0, h1 * 6.28, 0);
            quat.setFromEuler(euler);
            scale.set(w, h, d);
            houseMats.push(new THREE.Matrix4().compose(sample.position, quat, scale));
            houseCols.push(new THREE.Color().setHex(VINEYARD_WALL_COLORS[variant]));
          }
        }
      }
      if (houseMats.length > 0) {
        emit(group, this.houseWallGeo, this.houseWallMat, houseMats, houseCols, true);
        emit(group, this.houseRoofGeo, this.houseRoofMat, houseMats, null, true);
      }

      // Campanile church tower perched in one village per ~6 chunks
      if (chunkIndex % 6 === 2) {
        if (this.terrain.sampleInlandSurface(chunkIndex, 0.5, 0.22, sample)) {
          sample.position.y -= 0.8;
          const tower = new THREE.Mesh(this.towerGeo, this.houseWallMat);
          tower.position.copy(sample.position);
          tower.castShadow = true;
          const spire = new THREE.Mesh(this.towerSpireGeo, this.houseRoofMat);
          spire.position.copy(sample.position);
          spire.castShadow = true;
          group.add(tower, spire);
        }
      }
    }

    // === STAGE 5: Coastal Cliff Agaves ===
    if (rw[4] > 0.25) {
      const agaveMats: THREE.Matrix4[] = [];
      for (let k = 0; k < 22; k++) {
        const h1 = hashIdx(chunkIndex * 37 + k, 163);
        const h2 = hashIdx(chunkIndex * 37 + k, 179);
        const isLeft = h2 < 0.45;
        const ok = isLeft
          ? this.terrain.sampleBeachAtOffset(chunkIndex, (k + h1 * 0.8) / 22, 2.2 + h2 * 8.0, sample)
          : this.terrain.sampleInlandSurface(chunkIndex, (k + h1 * 0.8) / 22, 0.03 + h2 * 0.16, sample);
        if (ok && sample.position.y > 1.2) {
          sample.position.y -= 0.18;
          euler.set(0, h1 * 6.28, 0);
          quat.setFromEuler(euler);
          scale.setScalar(0.75 + h2 * 0.65);
          agaveMats.push(new THREE.Matrix4().compose(sample.position, quat, scale));
        }
      }
      if (agaveMats.length > 0) {
        emit(group, this.agaveGeo, this.agaveMat, agaveMats, null, true);
      }
    }

    // === STAGE 6: Seaside Town Pastel Buildings & Harbor Sailboats ===
    if (rw[5] > 0.25) {
      const townMats: THREE.Matrix4[] = [];
      const townCols: THREE.Color[] = [];
      for (let k = 0; k < 10; k++) {
        const h1 = hashIdx(chunkIndex * 61 + k, 193);
        const h2 = hashIdx(chunkIndex * 61 + k, 211);
        const w = 8.0 + h1 * 6.5;
        const h = 7.5 + h2 * 8.5;
        const d = 7.5 + (1 - h1) * 5.0;
        if (this.terrain.sampleInlandSurface(chunkIndex, 0.08 + k * 0.085, 0.08 + h2 * 0.22, sample)) {
          sample.position.y -= 0.7;
          euler.set(0, (h1 - 0.5) * 0.12, 0);
          quat.setFromEuler(euler);
          scale.set(w, h, d);
          townMats.push(new THREE.Matrix4().compose(sample.position, quat, scale));
          townCols.push(
            new THREE.Color().setHex(PASTEL_TOWN_COLORS[(chunkIndex + k) % PASTEL_TOWN_COLORS.length])
          );
        }
      }
      if (townMats.length > 0) {
        emit(group, this.townWallGeo, this.townWallMat, townMats, townCols, true);
        emit(group, this.townRoofGeo, this.houseRoofMat, townMats, null, true);
      }

      // Moored sailboats in Punta Stella harbor (y = 0)
      const boatMats: THREE.Matrix4[] = [];
      const p = new THREE.Vector3();
      const t = new THREE.Vector3();
      const r = new THREE.Vector3();
      const n = new THREE.Vector3();
      for (let k = 0; k < 3; k++) {
        const h1 = hashIdx(chunkIndex * 17 + k, 229);
        const s = this.spline.sampleAtDistance(splineChunk.startDistance + 35 + k * 75, p, t, r, n);
        p.addScaledVector(r, -(s.roadHalfWidth + 68 + h1 * 62));
        p.y = 0.0;
        euler.set(0, h1 * 6.28, 0);
        quat.setFromEuler(euler);
        scale.setScalar(0.9 + h1 * 0.35);
        boatMats.push(mat4.clone().compose(p, quat, scale));
      }
      if (boatMats.length > 0) {
        emit(group, this.boatHullGeo, this.boatHullMat, boatMats, null, true);
        emit(group, this.boatMastGeo, this.woodMat, boatMats, null, true);
        emit(group, this.boatSailGeo, this.boatSailMat, boatMats, null, false);
      }
    }
  }

  public dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
  }
}

function emit(
  group: THREE.Group,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  matrices: THREE.Matrix4[],
  colors: THREE.Color[] | null,
  castShadow: boolean
): void {
  const inst = new THREE.InstancedMesh(geo, mat, matrices.length);
  for (let i = 0; i < matrices.length; i++) {
    inst.setMatrixAt(i, matrices[i]);
    if (colors) inst.setColorAt(i, colors[i]);
  }
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  inst.castShadow = castShadow;
  inst.receiveShadow = true;
  group.add(inst);
}

function createReedClusterGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  const stalks = 7;
  for (let i = 0; i < stalks; i++) {
    const a = (i / stalks) * Math.PI * 2;
    const ox = Math.cos(a) * 0.35;
    const oz = Math.sin(a) * 0.35;
    const h = 1.2 + (i % 3) * 0.38;
    const tx = ox * 1.45;
    const tz = oz * 1.45;
    const base = positions.length / 3;
    positions.push(ox - 0.05, 0, oz, ox + 0.05, 0, oz, tx, h, tz);
    indices.push(base, base + 1, base + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createAgaveGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  const blades = 10;
  for (let i = 0; i < blades; i++) {
    const a = (i / blades) * Math.PI * 2;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const sx = -dz * 0.16;
    const sz = dx * 0.16;
    const len = 1.1 + (i % 2) * 0.35;
    const tipY = 0.65 + (i % 3) * 0.22;
    const base = positions.length / 3;
    positions.push(-sx, 0, -sz, sx, 0, sz, dx * len, tipY, dz * len);
    indices.push(base, base + 1, base + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function hashIdx(idx: number, salt: number): number {
  const n = Math.sin(idx * 12.9898 + salt * 78.233) * 43758.5453;
  return n - Math.floor(n);
}
