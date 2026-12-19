import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CHUNK_LENGTH, HighwaySpline, MAX_CHUNK_INDEX, SplineChunk } from './HighwaySpline';
import { Terrain, TerrainSurfaceSample } from './Terrain';
import { CURB_OUTER_OFFSET, INLAND_VERGE_WIDTH } from './RoadMesh';
import { createCoastalRockPBR, disposePBRTextureSet, PBRTextureSet } from '../textures/ProceduralPBR';
import { StageProps } from './StageProps';

export interface PropsOptions {
  scene: THREE.Scene;
  spline: HighwaySpline;
  terrain: Terrain;
}

interface PropChunkResources {
  group: THREE.Group;
}

/**
 * Infinite chunk-streaming pure-nature coastal props (250m chunks).
 * Zero boxy placeholder buildings; every palm, pine, cypress, bush, grass tuft,
 * outcrop, and boulder is grounded directly onto Terrain via bilinear sampling
 * and sunken -0.35m..-0.45m with randomized scale, lean, yaw, and color hue.
 */
export class Props {
  private readonly scene: THREE.Scene;
  private readonly spline: HighwaySpline;
  private readonly terrain: Terrain;
  private readonly stageProps: StageProps;
  private readonly chunks = new Map<number, PropChunkResources>();

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];

  private palmSwayUniform = { value: 0 };

  // Shared geometries & materials across all chunks
  private readonly palmTrunkGeo: THREE.BufferGeometry;
  private readonly palmCrownGeo: THREE.BufferGeometry;
  private readonly palmTrunkMat: THREE.MeshStandardMaterial;
  private readonly palmCrownMat: THREE.MeshStandardMaterial;

  private readonly pineTrunkGeo: THREE.BufferGeometry;
  private readonly pineCanopyGeo: THREE.BufferGeometry;
  private readonly pineTrunkMat: THREE.MeshStandardMaterial;
  private readonly pineCanopyMat: THREE.MeshStandardMaterial;

  private readonly cypTrunkGeo: THREE.BufferGeometry;
  private readonly cypCanopyGeo: THREE.BufferGeometry;
  private readonly cypCanopyMat: THREE.MeshStandardMaterial;

  private readonly bushGeo: THREE.BufferGeometry;
  private readonly bushMat: THREE.MeshStandardMaterial;

  private readonly grassGeo: THREE.BufferGeometry;
  private readonly grassMat: THREE.MeshStandardMaterial;

  private readonly rockPBR: PBRTextureSet;
  private readonly outcropGeo: THREE.BufferGeometry;
  private readonly outcropMat: THREE.MeshStandardMaterial;

  private readonly boulderGeo: THREE.BufferGeometry;
  private readonly boulderMat: THREE.MeshStandardMaterial;

  private readonly wallGeo: THREE.BufferGeometry;
  private readonly wallCapGeo: THREE.BufferGeometry;
  private readonly wallMat: THREE.MeshStandardMaterial;
  private readonly wallCapMat: THREE.MeshStandardMaterial;

  private readonly signPostGeo: THREE.BufferGeometry;
  private readonly signBoardGeo: THREE.BufferGeometry;
  private readonly signPostMat: THREE.MeshStandardMaterial;
  private readonly signBoardMat: THREE.MeshStandardMaterial;

  private readonly kmPostGeo: THREE.BufferGeometry;
  private readonly kmCapGeo: THREE.BufferGeometry;
  private readonly kmMat: THREE.MeshStandardMaterial;
  private readonly kmCapMat: THREE.MeshStandardMaterial;

  private readonly poleGeo: THREE.BufferGeometry;
  private readonly bulbGeo: THREE.BufferGeometry;
  private readonly poolGeo: THREE.BufferGeometry;
  private readonly poleMat: THREE.MeshStandardMaterial;
  private readonly bulbMat: THREE.MeshStandardMaterial;
  private readonly poolMat: THREE.MeshBasicMaterial;

  constructor(options: PropsOptions) {
    this.scene = options.scene;
    this.spline = options.spline;
    this.terrain = options.terrain;
    this.stageProps = new StageProps(this.spline, this.terrain);

    // 1. Palms (clamped t = clamp(y / 8.8, 0, 1) prevents NaN normals on bottom ring)
    this.palmTrunkGeo = new THREE.CylinderGeometry(0.15, 0.28, 8.8, 8, 7);
    this.palmTrunkGeo.translate(0, 4.4, 0);
    const tPos = this.palmTrunkGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < tPos.count; i++) {
      const y = tPos.getY(i);
      const t = THREE.MathUtils.clamp(y / 8.8, 0, 1);
      tPos.setX(i, tPos.getX(i) + Math.pow(t, 1.75) * 0.92);
    }
    this.palmTrunkGeo.computeVertexNormals();

    const barkTex = createPalmBarkTexture();
    this.textures.push(barkTex);
    this.palmTrunkMat = new THREE.MeshStandardMaterial({
      map: barkTex,
      color: 0xffffff,
      roughness: 0.92,
      metalness: 0.02,
    });

    this.palmCrownGeo = createPalmCrownGeometry();
    this.palmCrownGeo.translate(0.92, 8.7, 0);
    this.palmCrownMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.74,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    this.palmCrownMat.onBeforeCompile = (shader) => {
      shader.uniforms.uSwayTime = this.palmSwayUniform;
      shader.vertexShader =
        `uniform float uSwayTime;\n` +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          /* glsl */ `
          #include <begin_vertex>
          float frondDist = length(transformed.xz);
          float sway = sin(uSwayTime * 1.45 + float(gl_InstanceID) * 1.37) * 0.14 * smoothstep(0.4, 3.2, frondDist);
          transformed.y += sway;
          transformed.x += sway * 0.65;
          `
        );
    };

    // 2. Pines & Cypresses
    this.pineTrunkGeo = new THREE.CylinderGeometry(0.14, 0.28, 4.2, 6);
    this.pineTrunkGeo.translate(0, 2.1, 0);
    this.pineTrunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4635, roughness: 0.94 });
    this.pineCanopyGeo = createCoastalPineCanopyGeometry();
    this.pineCanopyMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.88,
      flatShading: true,
    });
    // Wind sway in vertex shader for alpine conifers (zero CPU cost)
    this.pineCanopyMat.onBeforeCompile = (shader) => {
      shader.uniforms.uSwayTime = this.palmSwayUniform;
      shader.vertexShader =
        `uniform float uSwayTime;\n` +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          /* glsl */ `
          #include <begin_vertex>
          float treeH = clamp((transformed.y - 2.2) / 7.0, 0.0, 1.0);
          float pSway = sin(uSwayTime * 1.1 + float(gl_InstanceID) * 2.13) * 0.22 * treeH * treeH;
          transformed.x += pSway;
          transformed.z += pSway * 0.45;
          `
        );
    };

    this.cypTrunkGeo = new THREE.CylinderGeometry(0.08, 0.16, 1.8, 5);
    this.cypTrunkGeo.translate(0, 0.9, 0);
    this.cypCanopyGeo = createTaperedCypressGeometry();
    this.cypCanopyMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.88,
      flatShading: true,
    });

    // 3. Displaced Bushes & Coastal Grass Tufts
    this.bushGeo = createDisplacedBushClusterGeometry();
    this.bushMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.94,
      flatShading: true,
    });

    this.grassGeo = createGrassTuftGeometry();
    this.grassMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.9,
      side: THREE.DoubleSide,
    });

    // 4. Stratified Outcrops & Boulders (world-space triplanar stone, zero stretched UVs)
    this.rockPBR = createCoastalRockPBR({ size: 512, anisotropy: 4 });
    const applyTriplanar = (mat: THREE.MeshStandardMaterial) => {
      mat.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vTriPos;\nvarying vec3 vTriNorm;')
          .replace(
            '#include <worldpos_vertex>',
            '#include <worldpos_vertex>\n#ifdef USE_INSTANCING\nvec4 triWp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);\nvTriNorm = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);\n#else\nvec4 triWp = modelMatrix * vec4(transformed, 1.0);\nvTriNorm = normalize(mat3(modelMatrix) * objectNormal);\n#endif\nvTriPos = triWp.xyz;'
          );
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vTriPos;\nvarying vec3 vTriNorm;')
          .replace(
            '#include <map_fragment>',
            `#ifdef USE_MAP
              vec3 blendW = abs(vTriNorm);
              blendW = pow(blendW, vec3(3.0));
              blendW /= max(blendW.x + blendW.y + blendW.z, 0.0001);
              float sScale = 0.22;
              vec4 tX = texture2D(map, vTriPos.zy * sScale);
              vec4 tY = texture2D(map, vTriPos.xz * sScale);
              vec4 tZ = texture2D(map, vTriPos.xy * sScale);
              diffuseColor *= (tX * blendW.x + tY * blendW.y + tZ * blendW.z);
            #endif`
          );
      };
    };

    this.outcropGeo = createStratifiedOutcropGeometry();
    this.outcropMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.rockPBR.map,
      normalMap: this.rockPBR.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: this.rockPBR.roughnessMap,
      roughness: 0.92,
      metalness: 0.0,
      flatShading: false,
    });
    applyTriplanar(this.outcropMat);

    this.boulderGeo = createJaggedBoulderGeometry();
    this.boulderMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.rockPBR.map,
      normalMap: this.rockPBR.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: this.rockPBR.roughnessMap,
      roughness: 0.92,
      metalness: 0.0,
      flatShading: false,
    });
    applyTriplanar(this.boulderMat);

    // 5. Stone Retaining Wall
    const stoneTex = createStoneWallTexture();
    this.textures.push(stoneTex);
    this.wallGeo = new THREE.BoxGeometry(0.62, 1.15, 4.32);
    this.wallGeo.translate(0, 0.42, 0);
    this.wallCapGeo = new THREE.BoxGeometry(0.72, 0.12, 4.34);
    this.wallCapGeo.translate(0, 1.02, 0);
    this.wallMat = new THREE.MeshStandardMaterial({ map: stoneTex, color: 0xa79986, roughness: 0.94 });
    this.wallCapMat = new THREE.MeshStandardMaterial({ color: 0xb9afa2, roughness: 0.88 });

    // 6. Yellow/Black Chevron Signs
    const chevronTex = createChevronSignTexture();
    this.textures.push(chevronTex);
    this.signPostGeo = new THREE.CylinderGeometry(0.035, 0.04, 1.85, 6);
    this.signPostGeo.translate(0, 0.92, 0);
    this.signBoardGeo = new THREE.BoxGeometry(0.76, 0.62, 0.05);
    this.signBoardGeo.translate(0, 1.52, 0);
    this.signPostMat = new THREE.MeshStandardMaterial({ color: 0x8d959e, metalness: 0.72, roughness: 0.42 });
    this.signBoardMat = new THREE.MeshStandardMaterial({ map: chevronTex, roughness: 0.35, metalness: 0.08 });

    // 7. Concrete Kilometer Posts
    this.kmPostGeo = new THREE.BoxGeometry(0.18, 0.88, 0.12);
    this.kmPostGeo.translate(0, 0.42, 0);
    this.kmCapGeo = new THREE.BoxGeometry(0.19, 0.16, 0.13);
    this.kmCapGeo.translate(0, 0.78, 0);
    this.kmMat = new THREE.MeshStandardMaterial({ color: 0xd8d3c9, roughness: 0.78 });
    this.kmCapMat = new THREE.MeshStandardMaterial({ color: 0x26292e, roughness: 0.45 });

    // 8. Streetlamps
    this.poleGeo = createStreetlampPoleGeometry();
    this.bulbGeo = new THREE.SphereGeometry(0.18, 8, 6);
    this.bulbGeo.scale(1.3, 0.65, 1.0);
    const poolTex = createWarmLampPoolTexture();
    this.textures.push(poolTex);
    this.poolGeo = new THREE.PlaneGeometry(11.5, 11.5);
    this.poolGeo.rotateX(-Math.PI / 2);
    this.poleMat = new THREE.MeshStandardMaterial({ color: 0x2b333a, roughness: 0.45, metalness: 0.72 });
    this.bulbMat = new THREE.MeshStandardMaterial({
      color: 0xffdfaa,
      emissive: 0xffb85c,
      emissiveIntensity: 0.2,
      roughness: 0.2,
    });
    this.poolMat = new THREE.MeshBasicMaterial({
      map: poolTex,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });

    this.geometries.push(
      this.palmTrunkGeo,
      this.palmCrownGeo,
      this.pineTrunkGeo,
      this.pineCanopyGeo,
      this.cypTrunkGeo,
      this.cypCanopyGeo,
      this.bushGeo,
      this.grassGeo,
      this.outcropGeo,
      this.boulderGeo,
      this.wallGeo,
      this.wallCapGeo,
      this.signPostGeo,
      this.signBoardGeo,
      this.kmPostGeo,
      this.kmCapGeo,
      this.poleGeo,
      this.bulbGeo,
      this.poolGeo
    );

    this.materials.push(
      this.palmTrunkMat,
      this.palmCrownMat,
      this.pineTrunkMat,
      this.pineCanopyMat,
      this.cypCanopyMat,
      this.bushMat,
      this.grassMat,
      this.outcropMat,
      this.boulderMat,
      this.wallMat,
      this.wallCapMat,
      this.signPostMat,
      this.signBoardMat,
      this.kmMat,
      this.kmCapMat,
      this.poleMat,
      this.bulbMat,
      this.poolMat
    );

    this.ensureChunksAround(0, 0, 8);
  }

  public getActiveChunkCount(): number {
    return this.chunks.size;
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
        res.group.traverse((obj) => {
          if (obj instanceof THREE.InstancedMesh) {
            obj.dispose();
          }
        });
        this.chunks.delete(key);
      }
    }
  }

  private buildChunk(chunkIndex: number): PropChunkResources {
    const splineChunk = this.spline.getChunk(chunkIndex);
    const group = new THREE.Group();

    const sample: TerrainSurfaceSample = {
      position: new THREE.Vector3(),
      normal: new THREE.Vector3(),
      slope: 0,
    };

    const palmMats: THREE.Matrix4[] = [];
    const palmTrunkCols: THREE.Color[] = [];
    const palmCrownCols: THREE.Color[] = [];

    const pineMats: THREE.Matrix4[] = [];
    const pineCols: THREE.Color[] = [];

    const cypMats: THREE.Matrix4[] = [];
    const cypCols: THREE.Color[] = [];

    const bushMats: THREE.Matrix4[] = [];
    const bushCols: THREE.Color[] = [];

    const grassMats: THREE.Matrix4[] = [];
    const grassCols: THREE.Color[] = [];

    const outcropMats: THREE.Matrix4[] = [];
    const outcropCols: THREE.Color[] = [];

    const boulderMats: THREE.Matrix4[] = [];
    const boulderCols: THREE.Color[] = [];

    const midSample = splineChunk.samples[Math.floor(splineChunk.samples.length * 0.5)];
    const midRW = midSample.routeBiomeWeights;
    const mat4 = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const euler = new THREE.Euler();
    const scale = new THREE.Vector3();

    // 1. Mediterranean Palms (only in coastal_cliff & coastal_town near sea level)
    const coastalPalmFactor = midRW[4] * 0.55 + midRW[5] * 1.15;
    const palmTries = coastalPalmFactor > 0.08 ? Math.round(12 + coastalPalmFactor * 24) : 0;
    for (let k = 0; k < palmTries; k++) {
      const seed = chunkIndex * 100 + k;
      const h1 = hashIndex(seed, 11);
      const h2 = hashIndex(seed, 29);
      const h3 = hashIndex(seed, 47);

      const uRing = (k + h1 * 0.85) / palmTries;
      const isBeachSide = h2 < 0.72;
      const uCol = isBeachSide ? 0.08 + h3 * 0.42 : 0.04 + h3 * 0.14;

      const ok = isBeachSide
        ? this.terrain.sampleBeachSurface(chunkIndex, uRing, uCol, sample)
        : this.terrain.sampleInlandSurface(chunkIndex, uRing, uCol, sample);

      if (ok && sample.position.y > 0.75 && sample.slope < 0.36) {
        const bwIdx = Math.min(
          splineChunk.samples.length - 1,
          Math.floor(uRing * (splineChunk.samples.length - 1))
        );
        const rw = splineChunk.samples[bwIdx].routeBiomeWeights;
        if (rw[4] * 0.55 + rw[5] * 1.1 < h3 * 0.65) continue;

        sample.position.y -= 0.45; // rooted firmly into terrain
        euler.set((h3 - 0.5) * 0.10, h2 * 6.28, (h1 - 0.5) * 0.14);
        quat.setFromEuler(euler);
        scale.setScalar(0.84 + h1 * 0.50);
        palmMats.push(new THREE.Matrix4().compose(sample.position, quat, scale));
        palmTrunkCols.push(new THREE.Color().setRGB(0.62 + h2 * 0.12, 0.50 + h2 * 0.08, 0.38 + h2 * 0.06));
        palmCrownCols.push(new THREE.Color().setRGB(0.26 + h3 * 0.09, 0.42 + h3 * 0.12, 0.18 + h3 * 0.05));
      }
    }

    // 2. Alpine Pines, Vineyard Cypresses, Bushes & Grass Tufts on Inland slopes (+right)
    const natureTries = 120;
    for (let k = 0; k < natureTries; k++) {
      const seed = chunkIndex * 200 + k;
      const h1 = hashIndex(seed, 73);
      const h2 = hashIndex(seed, 131);
      const h3 = hashIndex(seed, 197);

      const uRing = (k + h1 * 0.9) / natureTries;
      const uCol = 0.02 + Math.pow(h2, 1.4) * 0.74;

      if (!this.terrain.sampleInlandSurface(chunkIndex, uRing, uCol, sample)) continue;

      const bwIdx = Math.min(
        splineChunk.samples.length - 1,
        Math.floor(uRing * (splineChunk.samples.length - 1))
      );
      const s = splineChunk.samples[bwIdx];
      const bw = s.biomeWeights;
      const rw = s.routeBiomeWeights;

      // Above treeline in high_pass (rw[2] dominant) & inside tunnel: no tall trees
      const aboveTreeline = rw[2] > 0.55 || s.inTunnel;
      const forestScore =
        rw[0] * 0.72 + rw[1] * 1.25 + rw[2] * 0.04 + rw[3] * 0.85 + rw[4] * 0.45 + rw[5] * 0.28;
      const cluster = Math.sin(sample.position.x * 0.02 + sample.position.z * 0.017) * 0.5 + 0.5;

      if (!aboveTreeline && sample.normal.y >= 0.788 && uCol > 0.06 && cluster > 0.24 && h1 < forestScore) {
        this.terrain.sampleLowestInFootprint(chunkIndex, uRing, uCol, 0.008, 0.012, false, sample);
        sample.position.y -= 0.22; // 0.1-0.25m buried below lowest footprint sample, upright world-up
        euler.set(0, h1 * 6.28, 0);
        quat.setFromEuler(euler);
        const preferCypress = rw[3] > 0.45 ? h3 > 0.25 : h3 <= 0.55;
        if (!preferCypress && pineMats.length < 85) {
          // Fixed negative/tiny scale bug (old formula went negative when h3 < 0.18!)
          const treeScale = 0.78 + h3 * 0.95;
          scale.set(treeScale * (0.9 + h1 * 0.24), treeScale * (0.9 + h2 * 0.28), treeScale * (0.9 + h1 * 0.24));
          pineMats.push(new THREE.Matrix4().compose(sample.position, quat, scale));
          pineCols.push(new THREE.Color().setRGB(0.18 + h2 * 0.09, 0.29 + h2 * 0.12, 0.14 + h2 * 0.05));
        } else if (cypMats.length < 40) {
          const cypScale = 0.85 + h1 * 0.75;
          scale.set(cypScale * (0.88 + h2 * 0.22), cypScale * (0.95 + h3 * 0.25), cypScale * (0.88 + h2 * 0.22));
          cypMats.push(new THREE.Matrix4().compose(sample.position, quat, scale));
          cypCols.push(new THREE.Color().setRGB(0.16 + h3 * 0.07, 0.26 + h3 * 0.10, 0.13 + h3 * 0.04));
        }
      } else if (sample.slope < 0.48 && h3 < 0.44 && bushMats.length < 48) {
        sample.position.y -= 0.26;
        euler.set((h2 - 0.5) * 0.22, h1 * 6.28, (h3 - 0.5) * 0.22);
        quat.setFromEuler(euler);
        const s = 0.60 + h1 * 1.15;
        scale.set(s * 1.12, s * 0.85, s * 1.05);
        bushMats.push(new THREE.Matrix4().compose(sample.position, quat, scale));

        const desert = bw[2];
        const r = THREE.MathUtils.lerp(0.24 + h2 * 0.14, 0.42 + h2 * 0.12, desert);
        const g = THREE.MathUtils.lerp(0.34 + h2 * 0.12, 0.41 + h2 * 0.09, desert);
        const b = THREE.MathUtils.lerp(0.16 + h2 * 0.06, 0.23 + h2 * 0.06, desert);
        bushCols.push(new THREE.Color().setRGB(r, g, b));
      } else if (sample.slope < 0.42 && grassMats.length < 42) {
        sample.position.y -= 0.08;
        euler.set(0, h1 * 6.28, 0);
        quat.setFromEuler(euler);
        scale.setScalar(0.85 + h2 * 0.9);
        grassMats.push(new THREE.Matrix4().compose(sample.position, quat, scale));
        grassCols.push(
          new THREE.Color().setRGB(
            THREE.MathUtils.lerp(0.45, 0.62, bw[0] + bw[2] * 0.5),
            THREE.MathUtils.lerp(0.46, 0.55, bw[0]),
            0.22 + h3 * 0.10
          )
        );
      }
    }

    // Also add low wind-swept coastal grass tufts on Beach Coast dunes
    for (let k = 0; k < 28 && grassMats.length < 64; k++) {
      const seed = chunkIndex * 310 + k;
      const h1 = hashIndex(seed, 37);
      const h2 = hashIndex(seed, 67);
      if (this.terrain.sampleBeachSurface(chunkIndex, (k + h1) / 28, 0.10 + h2 * 0.34, sample)) {
        if (sample.position.y > 1.2 && sample.slope < 0.35) {
          sample.position.y -= 0.08;
          euler.set(0, h2 * 6.28, 0);
          quat.setFromEuler(euler);
          scale.setScalar(0.85 + h1 * 0.85);
          grassMats.push(new THREE.Matrix4().compose(sample.position, quat, scale));
          grassCols.push(new THREE.Color().setRGB(0.56 + h1 * 0.1, 0.52 + h1 * 0.08, 0.28));
        }
      }
    }

    // 3. Rock Outcrops & Boulders (4-corner footprint lowest height, buried 25-40%, slope <= 50 deg, road clearance >= 3m)
    for (let k = 0; k < 64; k++) {
      const seed = chunkIndex * 400 + k;
      const h1 = hashIndex(seed, 211);
      const h2 = hashIndex(seed, 251);
      const h3 = hashIndex(seed, 307);

      const uRing = (k + h1 * 0.85) / 64;
      const isBeach = h3 < 0.28;
      // Reject within 3m of road edge (uCol >= 0.05)
      const uCol = isBeach ? 0.22 + h2 * 0.42 : 0.055 + h2 * 0.42;

      const ok = this.terrain.sampleLowestInFootprint(chunkIndex, uRing, uCol, 0.012, 0.018, isBeach, sample);
      if (!ok || sample.position.y < -0.2) continue;
      // Reject rocks on slopes steeper than ~50 deg (cos(50 deg) ≈ 0.643)
      if (sample.normal.y < 0.643) continue;

      const bwIdx = Math.min(
        splineChunk.samples.length - 1,
        Math.floor(uRing * (splineChunk.samples.length - 1))
      );
      const bw = splineChunk.samples[bwIdx].biomeWeights;
      const nearRoad = !isBeach && uCol < 0.14;

      const paletteHex = COASTAL_ROCK_PALETTE[(k + Math.abs(chunkIndex) * 3) % COASTAL_ROCK_PALETTE.length];
      if (!isBeach && h1 > 0.50 - bw[2] * 0.18 && outcropMats.length < 26) {
        const s = Math.min(nearRoad ? 1.6 : 4.2, (0.9 + h3 * 1.45) * (1 + bw[2] * 0.35));
        const sy = s * (0.85 + h1 * 0.45);
        // Bury base 45% of outcrop height below lowest footprint point so rocks never float on slopes
        sample.position.y -= sy * 0.45;
        euler.set((h2 - 0.5) * 0.18, h1 * 6.28, (h3 - 0.5) * 0.18);
        quat.setFromEuler(euler);
        scale.set(s * (0.9 + h2 * 0.45), sy, s * (0.85 + h3 * 0.45));
        outcropMats.push(new THREE.Matrix4().compose(sample.position, quat, scale));
        const c = new THREE.Color().setHex(paletteHex);
        if (bw[2] > 0.05) c.lerp(RED_ROCK_TINT, bw[2] * 0.45);
        outcropCols.push(c);
      } else if (boulderMats.length < 28) {
        const s = Math.min(nearRoad ? 1.4 : 2.6, 0.65 + h2 * 1.15);
        const sy = s * 0.72;
        sample.position.y -= sy * 0.48;
        euler.set(h1 * 0.9, h2 * 6.28, h3 * 0.9);
        quat.setFromEuler(euler);
        scale.set(s * 1.15, sy, s);
        boulderMats.push(new THREE.Matrix4().compose(sample.position, quat, scale));
        const c = new THREE.Color().setHex(paletteHex);
        if (bw[2] > 0.05) c.lerp(RED_ROCK_TINT, bw[2] * 0.45);
        boulderCols.push(c);
      }
    }

    // Emit chunk InstancedMeshes
    if (palmMats.length > 0) {
      this.emitInstancedPair(group, this.palmTrunkGeo, this.palmTrunkMat, palmMats, palmTrunkCols, true);
      this.emitInstancedPair(group, this.palmCrownGeo, this.palmCrownMat, palmMats, palmCrownCols, true);
    }
    if (pineMats.length > 0) {
      this.emitInstanced(group, this.pineTrunkGeo, this.pineTrunkMat, pineMats, null, false);
      this.emitInstanced(group, this.pineCanopyGeo, this.pineCanopyMat, pineMats, pineCols, true);
    }
    if (cypMats.length > 0) {
      this.emitInstanced(group, this.cypTrunkGeo, this.pineTrunkMat, cypMats, null, false);
      this.emitInstanced(group, this.cypCanopyGeo, this.cypCanopyMat, cypMats, cypCols, true);
    }
    if (bushMats.length > 0) {
      this.emitInstanced(group, this.bushGeo, this.bushMat, bushMats, bushCols, true);
    }
    if (grassMats.length > 0) {
      this.emitInstanced(group, this.grassGeo, this.grassMat, grassMats, grassCols, false);
    }
    if (outcropMats.length > 0) {
      this.emitInstanced(group, this.outcropGeo, this.outcropMat, outcropMats, outcropCols, true);
    }
    if (boulderMats.length > 0) {
      this.emitInstanced(group, this.boulderGeo, this.boulderMat, boulderMats, boulderCols, true);
    }

    // 4. Road Furniture: Stone Retaining Walls (in Cliffs/Red Rock), Chevron Signs, KM Posts & Streetlamps
    this.addChunkRoadFurniture(splineChunk, group, mat4, quat);

    // 5. Art-directed stage landmark props (chalets, jetties, reeds, sun shafts, vineyard rows, village houses, church tower, agaves, pastel town, boats)
    this.stageProps.populateChunk(chunkIndex, splineChunk, group);

    return { group };
  }

  private addChunkRoadFurniture(
    splineChunk: SplineChunk,
    group: THREE.Group,
    mat4: THREE.Matrix4,
    quat: THREE.Quaternion
  ): void {
    const pos = new THREE.Vector3();
    const tan = new THREE.Vector3();
    const negTan = new THREE.Vector3();
    const right = new THREE.Vector3();
    const norm = new THREE.Vector3();
    const basis = new THREE.Matrix4();
    const scale = new THREE.Vector3(1, 1, 1);
    const yawFix = new THREE.Quaternion();
    const upAxis = new THREE.Vector3(0, 1, 0);

    // Stone retaining walls along Mountain Cliffs & Red Rock steep sections
    const midBW = splineChunk.samples[Math.floor(splineChunk.samples.length * 0.5)].biomeWeights;
    if (midBW[1] + midBW[2] > 0.55 && splineChunk.index % 2 === 1) {
      const segCount = Math.floor(CHUNK_LENGTH / 4.2);
      const wallInst = new THREE.InstancedMesh(this.wallGeo, this.wallMat, segCount);
      const capInst = new THREE.InstancedMesh(this.wallCapGeo, this.wallCapMat, segCount);
      wallInst.castShadow = true;
      wallInst.receiveShadow = true;
      capInst.castShadow = true;

      for (let i = 0; i < segCount; i++) {
        const s = this.spline.sampleAtDistance(
          splineChunk.startDistance + i * 4.2 + 2.1,
          pos,
          tan,
          right,
          norm
        );
        negTan.copy(tan).negate();
        basis.makeBasis(right, norm, negTan);
        quat.setFromRotationMatrix(basis);

        pos.addScaledVector(right, s.roadHalfWidth + INLAND_VERGE_WIDTH - 0.35).addScaledVector(norm, -0.15);
        mat4.compose(pos, quat, scale);
        wallInst.setMatrixAt(i, mat4);
        capInst.setMatrixAt(i, mat4);
      }
      wallInst.instanceMatrix.needsUpdate = true;
      capInst.instanceMatrix.needsUpdate = true;
      group.add(wallInst, capInst);
    }

    // Yellow-and-black chevron turn warning signs on sharp outer bends
    const signMats: THREE.Matrix4[] = [];
    let lastSignDist = splineChunk.startDistance - 100;
    for (let i = 0; i < splineChunk.samples.length; i++) {
      const s = splineChunk.samples[i];
      if (Math.abs(s.curvature) > 0.00058 && s.distance - lastSignDist >= 42) {
        lastSignDist = s.distance;
        const outerSide = s.curvature > 0 ? -1 : 1; // +right is inland, -right is ocean
        negTan.copy(s.tangent).negate();
        basis.makeBasis(s.right, s.normal, negTan);
        quat.setFromRotationMatrix(basis);
        yawFix.setFromAxisAngle(upAxis, outerSide * 0.25);
        quat.multiply(yawFix);

        const lat =
          outerSide < 0
            ? -(s.roadHalfWidth + CURB_OUTER_OFFSET + 0.3)
            : s.roadHalfWidth + INLAND_VERGE_WIDTH * 0.65;
        pos.copy(s.position).addScaledVector(s.right, lat).addScaledVector(s.normal, -0.05);
        signMats.push(new THREE.Matrix4().compose(pos, quat, scale));
      }
    }
    if (signMats.length > 0) {
      this.emitInstanced(group, this.signPostGeo, this.signPostMat, signMats, null, true);
      this.emitInstanced(group, this.signBoardGeo, this.signBoardMat, signMats, null, true);
    }

    // Concrete kilometer post (1 per 250m chunk = every 0.25 km)
    const kmSample = this.spline.sampleAtDistance(splineChunk.startDistance + 125, pos, tan, right, norm);
    negTan.copy(tan).negate();
    basis.makeBasis(right, norm, negTan);
    quat.setFromRotationMatrix(basis);
    pos.addScaledVector(right, -(kmSample.roadHalfWidth + CURB_OUTER_OFFSET + 0.28));
    mat4.compose(pos, quat, scale);
    const kmPost = new THREE.InstancedMesh(this.kmPostGeo, this.kmMat, 1);
    const kmCap = new THREE.InstancedMesh(this.kmCapGeo, this.kmCapMat, 1);
    kmPost.setMatrixAt(0, mat4);
    kmCap.setMatrixAt(0, mat4);
    kmPost.instanceMatrix.needsUpdate = true;
    kmCap.instanceMatrix.needsUpdate = true;
    group.add(kmPost, kmCap);

    // Arched highway streetlamps along the inland shoulder (2 per 250m chunk = every 125m)
    const lampCount = 2;
    const poleInst = new THREE.InstancedMesh(this.poleGeo, this.poleMat, lampCount);
    const bulbInst = new THREE.InstancedMesh(this.bulbGeo, this.bulbMat, lampCount);
    const poolInst = new THREE.InstancedMesh(this.poolGeo, this.poolMat, lampCount);
    poleInst.castShadow = true;

    for (let i = 0; i < lampCount; i++) {
      const s = this.spline.sampleAtDistance(
        splineChunk.startDistance + 60 + i * 125,
        pos,
        tan,
        right,
        norm
      );
      negTan.copy(tan).negate();
      basis.makeBasis(right, norm, negTan);
      quat.setFromRotationMatrix(basis);

      // Pole on inland shoulder facing left (-right) toward road
      yawFix.setFromAxisAngle(upAxis, Math.PI);
      quat.multiply(yawFix);

      const inlandEdge = s.roadHalfWidth + INLAND_VERGE_WIDTH * 0.45;
      const polePos = pos.clone().addScaledVector(right, inlandEdge);
      const bulbPos = pos.clone().addScaledVector(right, inlandEdge - 2.0).addScaledVector(norm, 6.72);
      const poolPos = pos.clone().addScaledVector(right, inlandEdge - 3.2).addScaledVector(norm, 0.04);

      poleInst.setMatrixAt(i, mat4.compose(polePos, quat, scale));
      bulbInst.setMatrixAt(i, mat4.compose(bulbPos, quat, scale));
      poolInst.setMatrixAt(i, mat4.compose(poolPos, quat, scale));
    }
    poleInst.instanceMatrix.needsUpdate = true;
    bulbInst.instanceMatrix.needsUpdate = true;
    poolInst.instanceMatrix.needsUpdate = true;
    group.add(poleInst, bulbInst, poolInst);
  }

  private emitInstanced(
    group: THREE.Group,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    matrices: THREE.Matrix4[],
    colors: THREE.Color[] | null,
    castShadow: boolean
  ): void {
    const inst = new THREE.InstancedMesh(geo, mat, matrices.length);
    inst.castShadow = castShadow;
    inst.receiveShadow = true;
    for (let i = 0; i < matrices.length; i++) {
      inst.setMatrixAt(i, matrices[i]);
      if (colors) inst.setColorAt(i, colors[i]);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (colors && inst.instanceColor) inst.instanceColor.needsUpdate = true;
    group.add(inst);
  }

  private emitInstancedPair(
    group: THREE.Group,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    matrices: THREE.Matrix4[],
    colors: THREE.Color[],
    castShadow: boolean
  ): void {
    this.emitInstanced(group, geo, mat, matrices, colors, castShadow);
  }

  public setNightFactor(factor: number): void {
    const f = THREE.MathUtils.clamp(factor, 0, 1);
    this.bulbMat.emissiveIntensity = 0.15 + f * 4.8;
    this.poolMat.opacity = f > 0.15 ? (f - 0.15) * 0.42 : 0;
  }

  public setVisible(visible: boolean): void {
    for (const c of this.chunks.values()) c.group.visible = visible;
  }

  /**
   * Audits active rock/tree prop bases against Terrain.heightAt(x, z) for the F4 report.
   */
  public auditFloatingProps(): { checked: number; violations: number } {
    const m = new THREE.Matrix4();
    const p = new THREE.Vector3();
    let checked = 0;
    let violations = 0;
    for (const chunk of this.chunks.values()) {
      chunk.group.traverse((obj) => {
        if (obj instanceof THREE.InstancedMesh) {
          if (obj.geometry !== this.pineCanopyGeo && obj.geometry !== this.boulderGeo && obj.geometry !== this.outcropGeo) return;
          for (let i = 0; i < obj.count; i++) {
            obj.getMatrixAt(i, m);
            p.setFromMatrixPosition(m);
            const gY = this.terrain.heightAt(p.x, p.z);
            checked++;
            if (p.y - gY > 0.3) violations++;
          }
        }
      });
    }
    return { checked, violations };
  }

  public update(elapsedSeconds: number): void {
    this.palmSwayUniform.value = elapsedSeconds;
  }

  public dispose(): void {
    for (const res of this.chunks.values()) {
      this.scene.remove(res.group);
    }
    this.chunks.clear();
    this.stageProps.dispose();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    disposePBRTextureSet(this.rockPBR);
  }
}

// Natural light/mid-tone limestone & granite tints (multiplied by rockPBR.map so they never render as black blobs)
const COASTAL_ROCK_PALETTE = [0xc8c4bc, 0xb8aa98, 0xa2a8ae, 0xc2b29c, 0x9c968c];
const RED_ROCK_TINT = new THREE.Color(0xc28a6e);

function hashIndex(idx: number, salt: number): number {
  const n = Math.sin(idx * 12.9898 + salt * 78.233) * 43758.5453;
  return n - Math.floor(n);
}

function hashVec(x: number, y: number, z: number): number {
  const n = Math.sin(x * 12.9898 + y * 41.141 + z * 78.233) * 43758.5453;
  return n - Math.floor(n);
}

function createPalmBarkTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#8b6a4e';
  ctx.fillRect(0, 0, 128, 256);

  for (let y = 0; y < 256; y += 8) {
    ctx.fillStyle = y % 16 === 0 ? 'rgba(58, 40, 26, 0.42)' : 'rgba(176, 145, 112, 0.25)';
    ctx.fillRect(0, y, 128, 3);
  }
  for (let i = 0; i < 320; i++) {
    const rx = (hashIndex(i, 3) * 128) | 0;
    const ry = (hashIndex(i, 9) * 256) | 0;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(48, 33, 21, 0.25)' : 'rgba(195, 165, 130, 0.22)';
    ctx.fillRect(rx, ry, 3, 7);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 3);
  tex.needsUpdate = true;
  return tex;
}

function createStoneWallTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#756a5d';
  ctx.fillRect(0, 0, 256, 128);

  const rows = 4;
  const rowH = 128 / rows;
  for (let r = 0; r < rows; r++) {
    let x = (r % 2) * -22;
    while (x < 256) {
      const w = 36 + ((hashIndex(r * 17 + x, 5) * 28) | 0);
      const shade = 115 + ((hashIndex(x, r * 31) * 42) | 0);
      ctx.fillStyle = `rgb(${shade}, ${shade - 8}, ${shade - 18})`;
      ctx.fillRect(x + 2, r * rowH + 2, w - 4, rowH - 4);
      x += w;
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createChevronSignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#f2b718';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = '#141619';
  ctx.lineWidth = 5;
  ctx.strokeRect(4, 4, 120, 120);

  ctx.fillStyle = '#141619';
  ctx.beginPath();
  ctx.moveTo(32, 20);
  ctx.lineTo(74, 20);
  ctx.lineTo(104, 64);
  ctx.lineTo(74, 108);
  ctx.lineTo(32, 108);
  ctx.lineTo(62, 64);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createGrassTuftGeometry(): THREE.BufferGeometry {
  const blades = 5;
  const positions: number[] = [];
  const indices: number[] = [];
  for (let b = 0; b < blades; b++) {
    const ang = (b / blades) * Math.PI;
    const dx = Math.cos(ang) * 0.35;
    const dz = Math.sin(ang) * 0.35;
    const lean = 0.25 + (b % 2) * 0.15;
    const base = positions.length / 3;
    positions.push(-dx, 0, -dz, dx, 0, dz, dx * lean, 0.72 + (b % 3) * 0.12, dz * lean);
    indices.push(base, base + 1, base + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createDisplacedBushClusterGeometry(): THREE.BufferGeometry {
  const lobes = [
    { x: 0, y: 0.45, z: 0, r: 0.78 },
    { x: -0.52, y: 0.34, z: 0.25, r: 0.56 },
    { x: 0.48, y: 0.36, z: -0.22, r: 0.58 },
    { x: 0.12, y: 0.72, z: 0.15, r: 0.48 },
  ];

  const positions: number[] = [];
  const indices: number[] = [];
  let vertexOffset = 0;

  for (const lobe of lobes) {
    const g = new THREE.IcosahedronGeometry(lobe.r, 1);
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const jagged = 0.72 + 0.56 * hashVec(vx * 3.7 + lobe.x, vy * 4.1, vz * 3.9 + lobe.z);
      positions.push(
        vx * jagged + lobe.x,
        Math.max(0.05, vy * jagged * 0.78 + lobe.y),
        vz * jagged + lobe.z
      );
    }
    const idxAttr = g.getIndex();
    if (idxAttr) {
      for (let i = 0; i < idxAttr.count; i++) {
        indices.push(idxAttr.getX(i) + vertexOffset);
      }
    } else {
      for (let i = 0; i < pos.count; i++) {
        indices.push(i + vertexOffset);
      }
    }
    vertexOffset += pos.count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  merged.setIndex(indices);
  merged.computeVertexNormals();
  return merged;
}

function createStratifiedOutcropGeometry(): THREE.BufferGeometry {
  const layers = [
    { x: 0, y: 0.65, z: 0, sx: 1.4, sy: 0.9, sz: 1.1 },
    { x: 0.35, y: 1.25, z: -0.15, sx: 0.95, sy: 1.1, sz: 0.85 },
    { x: -0.42, y: 0.95, z: 0.28, sx: 0.85, sy: 0.85, sz: 0.95 },
  ];
  const positions: number[] = [];
  const indices: number[] = [];
  let vertexOffset = 0;

  for (const layer of layers) {
    const raw = new THREE.DodecahedronGeometry(1.0, 1);
    raw.deleteAttribute('uv');
    raw.deleteAttribute('normal');
    const g = mergeVertices(raw, 1e-4);
    raw.dispose();

    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const crag = 0.78 + 0.42 * hashVec(vx * 2.9 + layer.x, vy * 3.3, vz * 2.7 + layer.z);
      positions.push(
        vx * layer.sx * crag + layer.x,
        vy * layer.sy * crag + layer.y,
        vz * layer.sz * crag + layer.z
      );
    }
    const idxAttr = g.getIndex();
    if (idxAttr) {
      for (let i = 0; i < idxAttr.count; i++) {
        indices.push(idxAttr.getX(i) + vertexOffset);
      }
    } else {
      for (let i = 0; i < pos.count; i++) {
        indices.push(i + vertexOffset);
      }
    }
    vertexOffset += pos.count;
    g.dispose();
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);

  // Continuous strata UVs + smooth welded normals
  const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
  const uvs = new Float32Array(posAttr.count * 2);
  for (let i = 0; i < posAttr.count; i++) {
    const px = posAttr.getX(i);
    const py = posAttr.getY(i);
    const pz = posAttr.getZ(i);
    uvs[i * 2] = px * 0.45 + pz * 0.35;
    uvs[i * 2 + 1] = py * 0.55;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

function createJaggedBoulderGeometry(): THREE.BufferGeometry {
  const raw = new THREE.DodecahedronGeometry(1.0, 1);
  raw.deleteAttribute('uv');
  raw.deleteAttribute('normal');
  const rockGeo = mergeVertices(raw, 1e-4);
  raw.dispose();

  const posAttr = rockGeo.getAttribute('position') as THREE.BufferAttribute;
  const uvs = new Float32Array(posAttr.count * 2);
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const n = 0.78 + 0.38 * hashVec(x * 3.1, y * 5.7, z * 4.3);
    const px = x * n;
    const py = y * n;
    const pz = z * n;
    posAttr.setXYZ(i, px, py, pz);
    uvs[i * 2] = px * 0.45 + pz * 0.35;
    uvs[i * 2 + 1] = py * 0.55;
  }
  rockGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  rockGeo.computeVertexNormals();
  return rockGeo;
}

function createTaperedCypressGeometry(): THREE.BufferGeometry {
  const tiers = [
    { radius: 0.98, height: 3.4, y: 2.8 },
    { radius: 0.78, height: 3.6, y: 4.8 },
    { radius: 0.46, height: 3.0, y: 6.9 },
  ];
  const positions: number[] = [];
  const indices: number[] = [];
  const radialSegs = 7;

  for (const tier of tiers) {
    const base = positions.length / 3;
    const tipIdx = base;
    positions.push(0, tier.y + tier.height * 0.5, 0);
    const yBase = tier.y - tier.height * 0.5;
    for (let i = 0; i < radialSegs; i++) {
      const a = (i / radialSegs) * Math.PI * 2;
      positions.push(Math.cos(a) * tier.radius, yBase, Math.sin(a) * tier.radius);
    }
    for (let i = 0; i < radialSegs; i++) {
      const next = (i + 1) % radialSegs;
      indices.push(tipIdx, base + 1 + next, base + 1 + i);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createPalmCrownGeometry(): THREE.BufferGeometry {
  const frondCount = 9;
  const segments = 5;
  const positions: number[] = [];
  const indices: number[] = [];

  for (let f = 0; f < frondCount; f++) {
    const angle = (f / frondCount) * Math.PI * 2 + (f % 2) * 0.18;
    const tilt = f % 2 === 0 ? 0.35 : 0.05;
    const dirX = Math.cos(angle);
    const dirZ = Math.sin(angle);
    const sideX = -dirZ;
    const sideZ = dirX;
    const baseIdx = positions.length / 3;

    for (let s = 0; s <= segments; s++) {
      const t = s / segments;
      const dist = t * 3.1;
      const archY = Math.sin(t * Math.PI * 0.72) * (1.1 + tilt) - t * t * 1.45;
      const width = Math.sin(t * Math.PI) * 0.42 + 0.05;

      const cx = dirX * dist;
      const cz = dirZ * dist;
      positions.push(
        cx - sideX * width,
        archY,
        cz - sideZ * width,
        cx + sideX * width,
        archY,
        cz + sideZ * width
      );
    }

    for (let s = 0; s < segments; s++) {
      const a = baseIdx + s * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createCoastalPineCanopyGeometry(): THREE.BufferGeometry {
  const tiers = [
    { radius: 1.85, height: 3.6, y: 4.1 },
    { radius: 1.42, height: 3.3, y: 6.0 },
    { radius: 0.88, height: 2.6, y: 7.7 },
  ];
  const positions: number[] = [];
  const indices: number[] = [];
  const radialSegs = 7;

  for (const tier of tiers) {
    const base = positions.length / 3;
    const tipIdx = base;
    positions.push(0, tier.y + tier.height * 0.5, 0);

    const yBase = tier.y - tier.height * 0.5;
    for (let i = 0; i < radialSegs; i++) {
      const a = (i / radialSegs) * Math.PI * 2;
      positions.push(Math.cos(a) * tier.radius, yBase, Math.sin(a) * tier.radius);
    }

    for (let i = 0; i < radialSegs; i++) {
      const next = (i + 1) % radialSegs;
      indices.push(tipIdx, base + 1 + next, base + 1 + i);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createStreetlampPoleGeometry(): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 5.4, 0),
    new THREE.Vector3(0.35, 6.55, 0),
    new THREE.Vector3(1.25, 6.95, 0),
    new THREE.Vector3(2.0, 6.82, 0),
  ]);
  return new THREE.TubeGeometry(curve, 12, 0.085, 6, false);
}

function createWarmLampPoolTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size * 0.5, size * 0.5, 4, size * 0.5, size * 0.5, size * 0.48);
  grad.addColorStop(0, 'rgba(255, 198, 118, 0.85)');
  grad.addColorStop(0.45, 'rgba(255, 165, 78, 0.34)');
  grad.addColorStop(1, 'rgba(255, 140, 50, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
