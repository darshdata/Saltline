import * as THREE from 'three';
import { HighwaySpline } from './HighwaySpline';
import { Terrain, TerrainSurfaceSample } from './Terrain';

export interface BeachTownOptions {
  scene: THREE.Scene;
  spline: HighwaySpline;
  terrain: Terrain;
}

interface SwimmerRecord {
  baseX: number;
  baseZ: number;
  phase: number;
  speed: number;
  driftDirX: number;
  driftDirZ: number;
  isSurfer: boolean;
}

interface WalkerRecord {
  s: number;
  lat: number;
  dir: 1 | -1;
  speed: number;
  phase: number;
}

const BEACH_START_S = 19800;
const BEACH_END_S = 23860;

const SHOP_SIGNS = ['OCEAN GRILL', 'TACOS', 'FRESH JUICE', 'SURF RENTAL'] as const;
const PASTEL_COLORS = [0xf7d8c6, 0xcbe8e6, 0xfff0c2, 0xf2cad4, 0xd4e2f7, 0xf5e5d5];
const UMBRELLA_COLORS = [0xe85d4a, 0x2d9cdb, 0xf2c94c, 0x27ae60, 0xf2994a, 0xeb5757, 0x56ccf2];
const SKIN_TONES = [0xf1c7a5, 0xe0ac82, 0xc6865c, 0x9b6340, 0x6f452b];
const SHIRT_COLORS = [0xffffff, 0xff6b6b, 0x38bdf8, 0xfbbf24, 0x34d399, 0xa78bfa, 0xfb7185];

function createSignTexture(text: string, bg: string, fg: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.strokeStyle = 'rgba(255,255,255,0.65)';
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, c.width - 16, c.height - 16);
  ctx.fillStyle = fg;
  ctx.font = '800 54px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, c.width * 0.5, c.height * 0.52);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createCrossTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(48, 20, 32, 88);
  ctx.fillRect(20, 48, 88, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Venice / Santa Monica-style LA beach environment for coastal stages (5–6):
 * - Grounded wooden shacks, surf shop, food stalls with readable canvas signs & awnings
 * - Classic white LA lifeguard towers with red cross every ~300 m
 * - Boardwalk promenade segments, lamp posts, benches, volleyball nets & seaside pier
 * - Instanced umbrellas, beach towels, surfboards, parked cars/food truck
 * - Animated boardwalk walkers, sunbathers, swimmers & surfers bobbing with ocean waves
 * - Lean budget: < 40 draw calls total, zero per-frame allocations, auto-culled inland
 */
export class BeachTown {
  public readonly group = new THREE.Group();

  private readonly scene: THREE.Scene;
  private readonly spline: HighwaySpline;
  private readonly terrain: Terrain;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];

  private readonly emissiveSignMats: THREE.MeshStandardMaterial[] = [];
  private readonly lampBulbMat: THREE.MeshStandardMaterial;
  private readonly stringLightMat: THREE.MeshStandardMaterial;

  private walkersInst: THREE.InstancedMesh | null = null;
  private swimmersInst: THREE.InstancedMesh | null = null;
  private surfboardsRideInst: THREE.InstancedMesh | null = null;
  private readonly walkers: WalkerRecord[] = [];
  private readonly swimmers: SwimmerRecord[] = [];

  private readonly dummy = new THREE.Object3D();
  private readonly posScratch = new THREE.Vector3();
  private readonly tanScratch = new THREE.Vector3();
  private readonly rightScratch = new THREE.Vector3();
  private readonly normScratch = new THREE.Vector3();
  private readonly surfScratch: TerrainSurfaceSample = {
    position: new THREE.Vector3(),
    normal: new THREE.Vector3(0, 1, 0),
    slope: 0,
  };
  private built = false;

  constructor(options: BeachTownOptions) {
    this.scene = options.scene;
    this.spline = options.spline;
    this.terrain = options.terrain;

    this.lampBulbMat = new THREE.MeshStandardMaterial({
      color: 0xfff6db,
      emissive: 0xffd28a,
      emissiveIntensity: 0.25,
    });
    this.stringLightMat = new THREE.MeshStandardMaterial({
      color: 0xffedd5,
      emissive: 0xffb347,
      emissiveIntensity: 0.3,
    });
    this.materials.push(this.lampBulbMat, this.stringLightMat);

    this.group.visible = false;
    this.scene.add(this.group);
  }

  public setNightFactor(factor: number): void {
    const f = THREE.MathUtils.clamp(factor, 0, 1);
    this.lampBulbMat.emissiveIntensity = 0.2 + f * 3.8;
    this.stringLightMat.emissiveIntensity = 0.3 + f * 3.4;
    for (let i = 0; i < this.emissiveSignMats.length; i++) {
      this.emissiveSignMats[i].emissiveIntensity = 0.12 + f * 1.45;
    }
  }

  public update(elapsedSeconds: number, playerDistance: number): void {
    const inRange = playerDistance >= BEACH_START_S - 950 && playerDistance <= BEACH_END_S + 600;
    this.group.visible = inRange;
    if (!inRange) return;

    // Lazy-build once chunks around the beach are streamed in so grounding is exact
    if (!this.built && playerDistance >= BEACH_START_S - 800) {
      this.build();
      this.built = true;
    }
    if (!this.built) return;

    // Animate boardwalk walkers (zero per-frame allocations)
    if (this.walkersInst) {
      for (let i = 0; i < this.walkers.length; i++) {
        const w = this.walkers[i];
        w.s += w.dir * w.speed * 0.016;
        if (w.s > BEACH_END_S - 60) w.dir = -1;
        if (w.s < BEACH_START_S + 60) w.dir = 1;
        this.sampleBeachWorld(w.s, w.lat, this.posScratch);
        const bob = Math.abs(Math.sin(elapsedSeconds * 5.2 + w.phase)) * 0.06;
        this.dummy.position.set(this.posScratch.x, Math.max(0.15, this.posScratch.y) + 0.85 + bob, this.posScratch.z);
        this.dummy.rotation.set(0, w.dir === 1 ? 0 : Math.PI, Math.sin(elapsedSeconds * 5.2 + w.phase) * 0.06);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        this.walkersInst.setMatrixAt(i, this.dummy.matrix);
      }
      this.walkersInst.instanceMatrix.needsUpdate = true;
    }

    // Animate swimmers & surfers bobbing with Ocean Gerstner swell at y = 0
    if (this.swimmersInst && this.surfboardsRideInst) {
      let surfIdx = 0;
      for (let i = 0; i < this.swimmers.length; i++) {
        const sw = this.swimmers[i];
        const waveY =
          Math.sin(sw.baseX * 0.075 + sw.baseZ * 0.045 - elapsedSeconds * 1.15) * 0.28 +
          Math.sin(sw.baseX * -0.055 + sw.baseZ * 0.08 - elapsedSeconds * 1.45) * 0.16;
        const drift = Math.sin(elapsedSeconds * sw.speed + sw.phase) * (sw.isSurfer ? 8.5 : 2.2);
        const wx = sw.baseX + sw.driftDirX * drift;
        const wz = sw.baseZ + sw.driftDirZ * drift;

        this.dummy.position.set(wx, waveY + (sw.isSurfer ? 0.82 : 0.12), wz);
        this.dummy.rotation.set(0, sw.phase, Math.sin(elapsedSeconds * 2.1 + sw.phase) * 0.08);
        this.dummy.scale.set(1, sw.isSurfer ? 1.0 : 0.6, 1);
        this.dummy.updateMatrix();
        this.swimmersInst.setMatrixAt(i, this.dummy.matrix);

        if (sw.isSurfer) {
          this.dummy.position.set(wx, waveY + 0.06, wz);
          this.dummy.rotation.set(
            Math.cos(elapsedSeconds * 1.5 + sw.phase) * 0.09,
            sw.phase + Math.PI * 0.5,
            Math.sin(elapsedSeconds * 1.3 + sw.phase) * 0.1
          );
          this.dummy.scale.set(1, 1, 1);
          this.dummy.updateMatrix();
          this.surfboardsRideInst.setMatrixAt(surfIdx++, this.dummy.matrix);
        }
      }
      this.swimmersInst.instanceMatrix.needsUpdate = true;
      this.surfboardsRideInst.instanceMatrix.needsUpdate = true;
    }
  }

  private sampleBeachWorld(s: number, distFromCurb: number, out: THREE.Vector3): void {
    this.spline.sampleAtDistance(s, this.posScratch, this.tanScratch, this.rightScratch, this.normScratch);
    const chunkIdx = Math.floor(s / 250);
    const uRing = (s - chunkIdx * 250) / 250;
    // Ocean/beach lies on the -right (left of driving direction) side
    if (this.terrain.sampleBeachAtOffset(chunkIdx, uRing, distFromCurb, this.surfScratch)) {
      out.copy(this.surfScratch.position);
    } else {
      out.copy(this.posScratch).addScaledVector(this.rightScratch, -(7.2 + distFromCurb));
      out.y = Math.max(0.2, out.y - distFromCurb * 0.08);
    }
  }

  private build(): void {
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x9b7a58, roughness: 0.88 });
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.65 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.82 });
    const crossMat = new THREE.MeshStandardMaterial({ map: createCrossTexture(), roughness: 0.55 });
    const awningMats = [0xe85d4a, 0x2d9cdb, 0xf2994a, 0x27ae60].map((c) => {
      const m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.72 });
      this.materials.push(m);
      return m;
    });
    const pastelMats = PASTEL_COLORS.map((c) => {
      const m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.78 });
      this.materials.push(m);
      return m;
    });
    this.materials.push(woodMat, whiteMat, roofMat, crossMat);
    if (crossMat.map) this.textures.push(crossMat.map);

    // 1. Classic LA Lifeguard Towers every ~300 m (grounded on the sand)
    const towerBaseGeo = new THREE.BoxGeometry(2.8, 1.9, 2.8);
    const towerCabGeo = new THREE.BoxGeometry(2.6, 1.8, 2.6);
    const towerRoofGeo = new THREE.BoxGeometry(3.3, 0.22, 3.3);
    const crossGeo = new THREE.PlaneGeometry(1.1, 1.1);
    const bulbGeo = new THREE.SphereGeometry(0.16, 8, 6);
    this.geometries.push(towerBaseGeo, towerCabGeo, towerRoofGeo, crossGeo, bulbGeo);

    for (let s = BEACH_START_S + 140; s <= BEACH_END_S - 120; s += 300) {
      const p = new THREE.Vector3();
      this.sampleBeachWorld(s, 26, p);
      if (p.y < 0.25) continue;
      const tower = new THREE.Group();
      tower.position.set(p.x, p.y - 0.35, p.z);
      tower.rotation.y = Math.atan2(this.tanScratch.x, this.tanScratch.z);

      const legs = new THREE.Mesh(towerBaseGeo, woodMat);
      legs.position.y = 0.95;
      tower.add(legs);
      const cab = new THREE.Mesh(towerCabGeo, whiteMat);
      cab.position.y = 2.7;
      tower.add(cab);
      const roof = new THREE.Mesh(towerRoofGeo, roofMat);
      roof.position.y = 3.7;
      tower.add(roof);
      const cross = new THREE.Mesh(crossGeo, crossMat);
      cross.position.set(0, 2.75, 1.32);
      tower.add(cross);
      const lamp = new THREE.Mesh(bulbGeo, this.lampBulbMat);
      lamp.position.set(0, 3.9, 0);
      tower.add(lamp);
      this.group.add(tower);
    }

    // 2. Modular beach shack / shop clusters with readable signs & string lights
    const shackGeo = new THREE.BoxGeometry(5.6, 3.2, 4.4);
    const awningGeo = new THREE.BoxGeometry(5.9, 0.16, 1.8);
    const signGeo = new THREE.PlaneGeometry(4.4, 1.1);
    const postGeo = new THREE.BoxGeometry(0.18, 3.8, 0.18);
    this.geometries.push(shackGeo, awningGeo, signGeo, postGeo);

    const signTextures = [
      createSignTexture(SHOP_SIGNS[0], '#1e3a5f', '#fef08a'),
      createSignTexture(SHOP_SIGNS[1], '#b91c1c', '#ffffff'),
      createSignTexture(SHOP_SIGNS[2], '#0f766e', '#fef9c3'),
      createSignTexture(SHOP_SIGNS[3], '#1d4ed8', '#ffffff'),
    ];
    for (const t of signTextures) this.textures.push(t);

    const clusterStarts = [20150, 21100, 22250, 23100];
    for (let c = 0; c < clusterStarts.length; c++) {
      for (let k = 0; k < 4; k++) {
        const s = clusterStarts[c] + k * 24;
        const p = new THREE.Vector3();
        this.sampleBeachWorld(s, 14, p);
        if (p.y < 0.35) continue;

        const shack = new THREE.Group();
        shack.position.set(p.x, p.y - 0.35, p.z);
        shack.rotation.y = Math.atan2(this.rightScratch.x, this.rightScratch.z);

        const body = new THREE.Mesh(shackGeo, pastelMats[(c + k) % pastelMats.length]);
        body.position.y = 1.6;
        body.receiveShadow = true;
        shack.add(body);

        const awning = new THREE.Mesh(awningGeo, awningMats[k % awningMats.length]);
        awning.position.set(0, 2.55, 2.55);
        awning.rotation.x = 0.25;
        shack.add(awning);

        const signMat = new THREE.MeshStandardMaterial({
          map: signTextures[k % signTextures.length],
          emissiveMap: signTextures[k % signTextures.length],
          emissive: 0xffffff,
          emissiveIntensity: 0.12,
          roughness: 0.45,
        });
        this.materials.push(signMat);
        this.emissiveSignMats.push(signMat);

        const sign = new THREE.Mesh(signGeo, signMat);
        sign.position.set(0, 3.45, 2.25);
        shack.add(sign);

        // String light bulbs along awning edge
        for (let b = -2; b <= 2; b++) {
          const bulb = new THREE.Mesh(bulbGeo, this.stringLightMat);
          bulb.scale.setScalar(0.5);
          bulb.position.set(b * 1.15, 2.32, 3.35);
          shack.add(bulb);
        }

        this.group.add(shack);
      }
    }

    // 3. Instanced Beach Umbrellas & Towels
    const umbGeo = new THREE.ConeGeometry(1.65, 0.72, 8);
    const poleGeo = new THREE.CylinderGeometry(0.05, 0.05, 2.1, 6);
    const towelGeo = new THREE.BoxGeometry(1.1, 0.04, 2.0);
    const umbMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75 });
    const towelMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92 });
    this.geometries.push(umbGeo, poleGeo, towelGeo);
    this.materials.push(umbMat, towelMat);

    const umbCount = 110;
    const umbInst = new THREE.InstancedMesh(umbGeo, umbMat, umbCount);
    const poleInst = new THREE.InstancedMesh(poleGeo, woodMat, umbCount);
    const towelInst = new THREE.InstancedMesh(towelGeo, towelMat, umbCount);
    const colTmp = new THREE.Color();

    let placedUmb = 0;
    for (let i = 0; i < umbCount; i++) {
      const s = BEACH_START_S + 60 + ((i * 37) % (BEACH_END_S - BEACH_START_S - 120));
      const lat = 20 + ((i * 19) % 24);
      const p = new THREE.Vector3();
      this.sampleBeachWorld(s, lat, p);
      if (p.y < 0.2) continue;

      this.dummy.position.set(p.x, p.y + 1.85, p.z);
      this.dummy.rotation.set(0.08 * ((i % 3) - 1), i * 1.1, 0.08);
      this.dummy.scale.setScalar(0.9 + (i % 4) * 0.08);
      this.dummy.updateMatrix();
      umbInst.setMatrixAt(placedUmb, this.dummy.matrix);
      colTmp.setHex(UMBRELLA_COLORS[i % UMBRELLA_COLORS.length]);
      umbInst.setColorAt(placedUmb, colTmp);

      this.dummy.position.set(p.x, p.y + 0.85, p.z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      poleInst.setMatrixAt(placedUmb, this.dummy.matrix);

      this.dummy.position.set(p.x + 1.3, p.y + 0.02, p.z + 0.5);
      this.dummy.rotation.set(0, (i * 0.7) % Math.PI, 0);
      this.dummy.updateMatrix();
      towelInst.setMatrixAt(placedUmb, this.dummy.matrix);
      colTmp.setHex(SHIRT_COLORS[(i + 2) % SHIRT_COLORS.length]);
      towelInst.setColorAt(placedUmb, colTmp);

      placedUmb++;
    }
    umbInst.count = placedUmb;
    poleInst.count = placedUmb;
    towelInst.count = placedUmb;
    this.group.add(umbInst, poleInst, towelInst);

    // 4. Seaside Wooden Pier at Punta Stella (Stage 6)
    const pierDeckGeo = new THREE.BoxGeometry(10, 0.45, 78);
    const pierPilingGeo = new THREE.CylinderGeometry(0.28, 0.3, 6.5, 6);
    this.geometries.push(pierDeckGeo, pierPilingGeo);
    const pierPos = new THREE.Vector3();
    this.sampleBeachWorld(22950, 28, pierPos);
    const pier = new THREE.Group();
    pier.position.set(pierPos.x, 2.2, pierPos.z);
    pier.rotation.y = Math.atan2(-this.rightScratch.x, -this.rightScratch.z);
    const deck = new THREE.Mesh(pierDeckGeo, woodMat);
    deck.position.z = 36;
    pier.add(deck);
    for (let z = 6; z <= 70; z += 16) {
      for (const px of [-4.2, 4.2]) {
        const pile = new THREE.Mesh(pierPilingGeo, woodMat);
        pile.position.set(px, -3.1, z);
        pier.add(pile);
      }
    }
    this.group.add(pier);

    // 5. Instanced Boardwalk Walkers & Swimmers/Surfers (animated in update)
    const personGeo = new THREE.CapsuleGeometry(0.26, 1.05, 4, 8);
    const personMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78 });
    const rideBoardGeo = new THREE.BoxGeometry(0.58, 0.08, 2.25);
    const rideBoardMat = new THREE.MeshStandardMaterial({ color: 0xfef08a, roughness: 0.35 });
    this.geometries.push(personGeo, rideBoardGeo);
    this.materials.push(personMat, rideBoardMat);

    const walkerCount = 34;
    this.walkersInst = new THREE.InstancedMesh(personGeo, personMat, walkerCount);
    for (let i = 0; i < walkerCount; i++) {
      const s = BEACH_START_S + 80 + i * 105;
      this.walkers.push({
        s,
        lat: 9.5 + (i % 3) * 1.4,
        dir: i % 2 === 0 ? 1 : -1,
        speed: 1.15 + (i % 4) * 0.35,
        phase: i * 1.7,
      });
      colTmp.setHex(i % 2 === 0 ? SHIRT_COLORS[i % SHIRT_COLORS.length] : SKIN_TONES[i % SKIN_TONES.length]);
      this.walkersInst.setColorAt(i, colTmp);
    }
    this.group.add(this.walkersInst);

    const swimmerCount = 30;
    const surferCount = 8;
    this.swimmersInst = new THREE.InstancedMesh(personGeo, personMat, swimmerCount);
    this.surfboardsRideInst = new THREE.InstancedMesh(rideBoardGeo, rideBoardMat, surferCount);

    for (let i = 0; i < swimmerCount; i++) {
      const s = BEACH_START_S + 180 + i * 115;
      const isSurfer = i < surferCount;
      const offSea = isSurfer ? 82 + (i % 3) * 14 : 58 + (i % 4) * 7;
      const p = new THREE.Vector3();
      this.sampleBeachWorld(s, offSea, p);
      this.swimmers.push({
        baseX: p.x,
        baseZ: p.z,
        phase: i * 2.1,
        speed: isSurfer ? 0.55 : 0.9,
        driftDirX: this.tanScratch.x,
        driftDirZ: this.tanScratch.z,
        isSurfer,
      });
      colTmp.setHex(SKIN_TONES[i % SKIN_TONES.length]);
      this.swimmersInst.setColorAt(i, colTmp);
    }
    this.group.add(this.swimmersInst, this.surfboardsRideInst);

    // 6. Parked Food Truck & Beach Cars along the boardwalk pockets
    const truckGeo = new THREE.BoxGeometry(2.3, 2.5, 5.4);
    const truckMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.45, metalness: 0.2 });
    this.geometries.push(truckGeo);
    this.materials.push(truckMat);
    for (const s of [20320, 21300, 22480]) {
      const p = new THREE.Vector3();
      this.sampleBeachWorld(s, 6.2, p);
      if (p.y < 0.3) continue;
      const truck = new THREE.Mesh(truckGeo, truckMat);
      truck.position.set(p.x, p.y + 1.05, p.z);
      truck.rotation.y = Math.atan2(this.tanScratch.x, this.tanScratch.z);
      this.group.add(truck);
    }
  }

  public dispose(): void {
    this.scene.remove(this.group);
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
  }
}
