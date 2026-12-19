import * as THREE from 'three';

export interface PBRTextureSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
}

export interface AsphaltTextureOptions {
  size?: number;
  anisotropy?: number;
  repeatX?: number;
  repeatY?: number;
}

function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function configureTexture(
  canvas: HTMLCanvasElement,
  colorSpace: THREE.ColorSpace,
  anisotropy: number,
  repeatX: number,
  repeatY: number
): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = colorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Generates a tileable 1024x1024 procedural weathered asphalt PBR texture set
 * with longitudinal tire-wear grooves, fine aggregate sparkle, tar-sealed
 * hairline cracks, muted roughness variation, and smoothed Sobel normals.
 */
export function createAsphaltPBR(options: AsphaltTextureOptions = {}): PBRTextureSet {
  const size = options.size ?? 1024;
  const anisotropy = options.anisotropy ?? 8;
  const repeatX = options.repeatX ?? 1;
  const repeatY = options.repeatY ?? 1;

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const albedoCtx = albedoCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const roughCtx = roughCanvas.getContext('2d')!;

  const normalCanvas = document.createElement('canvas');
  normalCanvas.width = size;
  normalCanvas.height = size;
  const normalCtx = normalCanvas.getContext('2d')!;

  const albedoImg = albedoCtx.createImageData(size, size);
  const roughImg = roughCtx.createImageData(size, size);
  const normalImg = normalCtx.createImageData(size, size);

  const albedoData = albedoImg.data;
  const roughData = roughImg.data;
  const normalData = normalImg.data;

  const rawHeight = new Float32Array(size * size);
  const smoothHeight = new Float32Array(size * size);
  const rand = createMulberry32(0x5a1711e);

  // 4 realistic tire-wear tracks (2 per lane) across full road width
  const trackProfile = new Float32Array(size);
  for (let x = 0; x < size; x++) {
    const u = x / size;
    const g1 = (u - 0.19) / 0.055;
    const g2 = (u - 0.36) / 0.055;
    const g3 = (u - 0.64) / 0.055;
    const g4 = (u - 0.81) / 0.055;
    trackProfile[x] =
      Math.exp(-g1 * g1) + Math.exp(-g2 * g2) + Math.exp(-g3 * g3) + Math.exp(-g4 * g4);
  }

  for (let y = 0; y < size; y++) {
    const vAngle = (y / size) * Math.PI * 2;
    const longWave = Math.sin(vAngle * 2) * 0.5 + Math.cos(vAngle * 5) * 0.35;

    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const pIdx = idx * 4;

      const uAngle = (x / size) * Math.PI * 2;
      const macroNoise =
        Math.sin(uAngle * 3 + vAngle * 2) * 0.35 +
        Math.cos(uAngle * 7 - vAngle * 4) * 0.25 +
        longWave * 0.22;

      const grain = rand();
      const micro = (rand() - 0.5) * 10;
      const aggregate =
        grain > 0.972 ? 16 + rand() * 14 : grain < 0.06 ? -9 : (grain - 0.5) * 11;

      const wear = trackProfile[x];
      const baseValue = 47 + macroNoise * 4.2 + micro * 0.35 + aggregate - wear * 6.5;

      const r = Math.max(20, Math.min(115, baseValue + 1.5));
      const g = Math.max(20, Math.min(115, baseValue + 0.5));
      const b = Math.max(22, Math.min(120, baseValue + 2.5));

      albedoData[pIdx] = r;
      albedoData[pIdx + 1] = g;
      albedoData[pIdx + 2] = b;
      albedoData[pIdx + 3] = 255;

      // Worn tracks are slightly smoother/glossier so sun glints naturally along wheel paths
      const roughVal = Math.max(
        110,
        Math.min(240, 210 - wear * 52 - (grain > 0.972 ? 22 : 0) + (rand() - 0.5) * 14)
      );
      roughData[pIdx] = roughVal;
      roughData[pIdx + 1] = roughVal;
      roughData[pIdx + 2] = roughVal;
      roughData[pIdx + 3] = 255;

      rawHeight[idx] = 0.5 + (aggregate + micro * 0.3) * 0.008 + macroNoise * 0.03 - wear * 0.025;
    }
  }

  // Stamp subtle tar-sealed hairline crack seams across the road tile
  const tarCracks = 9;
  for (let c = 0; c < tarCracks; c++) {
    let cx = rand() * size;
    let cy = rand() * size;
    let angle = rand() * Math.PI * 2;
    const steps = 45 + Math.floor(rand() * 55);
    for (let s = 0; s < steps; s++) {
      angle += (rand() - 0.5) * 0.55;
      cx = (cx + Math.cos(angle) * 2.2 + size) % size;
      cy = (cy + Math.sin(angle) * 2.2 + size) % size;
      const ix = Math.floor(cx);
      const iy = Math.floor(cy);
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const px = (ix + ox + size) % size;
          const py = (iy + oy + size) % size;
          const idx = py * size + px;
          const pIdx = idx * 4;
          const w = ox === 0 && oy === 0 ? 0.65 : 0.3;
          albedoData[pIdx] = Math.round(albedoData[pIdx] * (1 - w) + 22 * w);
          albedoData[pIdx + 1] = Math.round(albedoData[pIdx + 1] * (1 - w) + 21 * w);
          albedoData[pIdx + 2] = Math.round(albedoData[pIdx + 2] * (1 - w) + 20 * w);
          roughData[pIdx] = Math.round(roughData[pIdx] * (1 - w) + 125 * w);
          roughData[pIdx + 1] = roughData[pIdx];
          roughData[pIdx + 2] = roughData[pIdx];
          rawHeight[idx] -= 0.04 * w;
        }
      }
    }
  }

  // Smooth the height field with a 3x3 wrapped box filter
  const mask = size - 1;
  for (let y = 0; y < size; y++) {
    const ym1 = (y - 1) & mask;
    const yp1 = (y + 1) & mask;
    for (let x = 0; x < size; x++) {
      const xm1 = (x - 1) & mask;
      const xp1 = (x + 1) & mask;
      const sum =
        rawHeight[ym1 * size + xm1] +
        rawHeight[ym1 * size + x] +
        rawHeight[ym1 * size + xp1] +
        rawHeight[y * size + xm1] +
        rawHeight[y * size + x] * 2.0 +
        rawHeight[y * size + xp1] +
        rawHeight[yp1 * size + xm1] +
        rawHeight[yp1 * size + x] +
        rawHeight[yp1 * size + xp1];
      smoothHeight[y * size + x] = sum * 0.1;
    }
  }

  const normalStrength = 1.05;
  for (let y = 0; y < size; y++) {
    const ym1 = (y - 1) & mask;
    const yp1 = (y + 1) & mask;
    for (let x = 0; x < size; x++) {
      const xm1 = (x - 1) & mask;
      const xp1 = (x + 1) & mask;

      const tl = smoothHeight[ym1 * size + xm1];
      const t = smoothHeight[ym1 * size + x];
      const tr = smoothHeight[ym1 * size + xp1];
      const l = smoothHeight[y * size + xm1];
      const r = smoothHeight[y * size + xp1];
      const bl = smoothHeight[yp1 * size + xm1];
      const b = smoothHeight[yp1 * size + x];
      const br = smoothHeight[yp1 * size + xp1];

      const dx = tr + 2 * r + br - (tl + 2 * l + bl);
      const dy = bl + 2 * b + br - (tl + 2 * t + tr);

      let nx = -dx * normalStrength;
      let ny = -dy * normalStrength;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const pIdx = (y * size + x) * 4;
      normalData[pIdx] = Math.round((nx * 0.5 + 0.5) * 255);
      normalData[pIdx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      normalData[pIdx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      normalData[pIdx + 3] = 255;
    }
  }

  albedoCtx.putImageData(albedoImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);
  normalCtx.putImageData(normalImg, 0, 0);

  return {
    map: configureTexture(albedoCanvas, THREE.SRGBColorSpace, anisotropy, repeatX, repeatY),
    roughnessMap: configureTexture(roughCanvas, THREE.NoColorSpace, anisotropy, repeatX, repeatY),
    normalMap: configureTexture(normalCanvas, THREE.NoColorSpace, anisotropy, repeatX, repeatY),
  };
}

export interface RockTextureOptions {
  size?: number;
  anisotropy?: number;
}

/**
 * Generates a tileable 512x512 procedural coastal stone PBR texture set
 * with layered horizontal/diagonal sedimentary strata, dark granite seams,
 * crevice AO lines, subtle lichen/mineral speckles, 0.85-0.98 roughness,
 * and a Sobel normal map.
 */
export function createCoastalRockPBR(options: RockTextureOptions = {}): PBRTextureSet {
  const size = options.size ?? 512;
  const anisotropy = options.anisotropy ?? 8;

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const albedoCtx = albedoCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const roughCtx = roughCanvas.getContext('2d')!;

  const normalCanvas = document.createElement('canvas');
  normalCanvas.width = size;
  normalCanvas.height = size;
  const normalCtx = normalCanvas.getContext('2d')!;

  const albedoImg = albedoCtx.createImageData(size, size);
  const roughImg = roughCtx.createImageData(size, size);
  const normalImg = normalCtx.createImageData(size, size);

  const aData = albedoImg.data;
  const rData = roughImg.data;
  const nData = normalImg.data;

  const rawHeight = new Float32Array(size * size);
  const smoothHeight = new Float32Array(size * size);
  const rand = createMulberry32(0x720c451);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const vAng = v * Math.PI * 2;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const uAng = u * Math.PI * 2;
      const idx = y * size + x;
      const pIdx = idx * 4;

      // Isotropic multi-octave value noise (zero contour stripes / banding)
      const n1 = Math.sin(uAng * 3.0 + Math.cos(vAng * 2.0) * 1.7) * Math.cos(vAng * 3.0 - Math.sin(uAng * 4.0) * 1.3) * 0.5 + 0.5;
      const n2 = Math.sin(uAng * 7.0 - vAng * 5.0 + 2.1) * Math.cos(uAng * 5.0 + vAng * 9.0) * 0.5 + 0.5;
      const n3 = Math.sin(uAng * 13.0 + vAng * 11.0) * Math.sin(vAng * 17.0 - uAng * 9.0) * 0.5 + 0.5;
      const mineral = n1 * 0.5 + n2 * 0.32 + n3 * 0.18;

      const grain = rand();
      const speckle = (grain - 0.5) * 34;
      const fracture = mineral < 0.28 ? (0.28 - mineral) * 180 : 0;
      const lichen = mineral > 0.76 && grain > 0.58 ? 1 : 0;

      // Natural mottled granite / weathered coastal limestone base
      let r = 132 + mineral * 54 - fracture + speckle * 0.55;
      let g = 128 + mineral * 50 - fracture + speckle * 0.52;
      let b = 122 + mineral * 46 - fracture + speckle * 0.48;

      if (lichen) {
        r = r * 0.78 + 108 * 0.22;
        g = g * 0.78 + 122 * 0.22;
        b = b * 0.78 + 82 * 0.22;
      }

      aData[pIdx] = Math.max(48, Math.min(208, r));
      aData[pIdx + 1] = Math.max(46, Math.min(202, g));
      aData[pIdx + 2] = Math.max(44, Math.min(194, b));
      aData[pIdx + 3] = 255;

      // Roughness 0.85 (217) on worn faces -> 0.98 (250) in fractures
      const roughVal = Math.max(217, Math.min(252, 224 + fracture * 0.45 + (grain - 0.5) * 14));
      rData[pIdx] = roughVal;
      rData[pIdx + 1] = roughVal;
      rData[pIdx + 2] = roughVal;
      rData[pIdx + 3] = 255;

      rawHeight[idx] = mineral * 0.72 + (grain - 0.5) * 0.18 - fracture * 0.002;
    }
  }

  const mask = size - 1;
  for (let y = 0; y < size; y++) {
    const ym1 = (y - 1) & mask;
    const yp1 = (y + 1) & mask;
    for (let x = 0; x < size; x++) {
      const xm1 = (x - 1) & mask;
      const xp1 = (x + 1) & mask;
      smoothHeight[y * size + x] =
        (rawHeight[ym1 * size + xm1] +
          rawHeight[ym1 * size + x] +
          rawHeight[ym1 * size + xp1] +
          rawHeight[y * size + xm1] +
          rawHeight[y * size + x] * 2 +
          rawHeight[y * size + xp1] +
          rawHeight[yp1 * size + xm1] +
          rawHeight[yp1 * size + x] +
          rawHeight[yp1 * size + xp1]) *
        0.1;
    }
  }

  const normalStrength = 2.0;
  for (let y = 0; y < size; y++) {
    const ym1 = (y - 1) & mask;
    const yp1 = (y + 1) & mask;
    for (let x = 0; x < size; x++) {
      const xm1 = (x - 1) & mask;
      const xp1 = (x + 1) & mask;

      const tl = smoothHeight[ym1 * size + xm1];
      const t = smoothHeight[ym1 * size + x];
      const tr = smoothHeight[ym1 * size + xp1];
      const l = smoothHeight[y * size + xm1];
      const r = smoothHeight[y * size + xp1];
      const bl = smoothHeight[yp1 * size + xm1];
      const b = smoothHeight[yp1 * size + x];
      const br = smoothHeight[yp1 * size + xp1];

      const dx = tr + 2 * r + br - (tl + 2 * l + bl);
      const dy = bl + 2 * b + br - (tl + 2 * t + tr);

      let nx = -dx * normalStrength;
      let ny = -dy * normalStrength;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const pIdx = (y * size + x) * 4;
      nData[pIdx] = Math.round((nx * 0.5 + 0.5) * 255);
      nData[pIdx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      nData[pIdx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      nData[pIdx + 3] = 255;
    }
  }

  albedoCtx.putImageData(albedoImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);
  normalCtx.putImageData(normalImg, 0, 0);

  return {
    map: configureTexture(albedoCanvas, THREE.SRGBColorSpace, anisotropy, 1, 1),
    roughnessMap: configureTexture(roughCanvas, THREE.NoColorSpace, anisotropy, 1, 1),
    normalMap: configureTexture(normalCanvas, THREE.NoColorSpace, anisotropy, 1, 1),
  };
}

export function disposePBRTextureSet(set: PBRTextureSet): void {
  set.map.dispose();
  set.roughnessMap.dispose();
  set.normalMap.dispose();
}
