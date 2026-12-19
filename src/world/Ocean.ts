import * as THREE from 'three';

export interface OceanLightingState {
  sunDir: THREE.Vector3;
  deepColor: THREE.Color;
  midColor: THREE.Color;
  shallowColor: THREE.Color;
  horizonColor: THREE.Color;
  zenithColor: THREE.Color;
  sunColor: THREE.Color;
  fogColor: THREE.Color;
  fogDensity: number;
  sunGlitter: number;
}

export interface OceanOptions {
  scene: THREE.Scene;
  sunDirection: THREE.Vector3;
  coastTexture: THREE.DataTexture;
}

/**
 * Generates a seamless tileable 256x256 procedural wave normal map DataTexture.
 * Zero external asset downloads and much faster than per-pixel multi-octave noise.
 */
function createProceduralWaterNormalMap(size = 256): THREE.DataTexture {
  const height = new Float32Array(size * size);
  const twoPi = Math.PI * 2;

  for (let y = 0; y < size; y++) {
    const v = (y / size) * twoPi;
    for (let x = 0; x < size; x++) {
      const u = (x / size) * twoPi;
      // Seamless periodic sum of swells and ripples
      let h = 0;
      h += Math.sin(u * 2 + v * 1) * 0.30;
      h += Math.sin(u * -1 + v * 3) * 0.24;
      h += Math.sin(u * 4 + v * -3 + 0.7) * 0.16;
      h += Math.sin(u * -5 + v * -4 + 1.9) * 0.11;
      h += Math.sin(u * 8 + v * 6 + 2.4) * 0.06;
      h += Math.sin(u * -9 + v * 7 + 0.3) * 0.045;
      h += Math.sin(u * 13 + v * -11 + 1.1) * 0.03;
      height[y * size + x] = h;
    }
  }

  const data = new Uint8Array(size * size * 4);
  const strength = 2.6;
  for (let y = 0; y < size; y++) {
    const y0 = (y - 1 + size) % size;
    const y1 = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const x0 = (x - 1 + size) % size;
      const x1 = (x + 1) % size;
      const dx = (height[y * size + x1] - height[y * size + x0]) * strength;
      const dy = (height[y1 * size + x] - height[y0 * size + x]) * strength;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const nx = -dx * invLen;
      const ny = -dy * invLen;
      const nz = invLen;
      const idx = (y * size + x) * 4;
      data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Lean, high-realism player-tracking GLSL ocean surface at y = 0:
 * - Near mesh with 5 Gerstner waves (long swell + medium + small chop)
 * - Low-vertex far ring skirt extending seamlessly to the horizon
 * - Two scrolling procedural normal maps (zero external textures, zero extra passes)
 * - Depth-based turquoise -> deep blue gradient, Fresnel sky reflection, sun glitter path
 * - Animated shoreline swash foam + 2 offshore breaking wave crest lines
 * - Stage-aware `setWaveScale()` so Stage 1 Lago di Sera is calm glass while coastal stages roll
 */
export class Ocean {
  public readonly mesh: THREE.Mesh;
  public readonly farMesh: THREE.Mesh;

  private readonly scene: THREE.Scene;
  private readonly nearGeo: THREE.PlaneGeometry;
  private readonly farGeo: THREE.RingGeometry;
  private readonly normalMapA: THREE.DataTexture;
  private readonly normalMapB: THREE.DataTexture;
  private readonly material: THREE.ShaderMaterial;
  private targetWaveScale = 1.0;

  constructor(options: OceanOptions) {
    this.scene = options.scene;

    this.normalMapA = createProceduralWaterNormalMap(256);
    this.normalMapB = createProceduralWaterNormalMap(256);

    // Near high-detail water mesh (single draw call) + cheap low-vertex far ring
    this.nearGeo = new THREE.PlaneGeometry(2400, 2400, 88, 88);
    this.nearGeo.rotateX(-Math.PI / 2);

    this.farGeo = new THREE.RingGeometry(1180, 5600, 48, 4);
    this.farGeo.rotateX(-Math.PI / 2);

    this.material = new THREE.ShaderMaterial({
      transparent: true,
      uniforms: {
        uTime: { value: 0 },
        uWaveScale: { value: 1.0 },
        uSunDir: { value: options.sunDirection.clone().normalize() },
        uCoastTex: { value: options.coastTexture },
        uNormalMapA: { value: this.normalMapA },
        uNormalMapB: { value: this.normalMapB },
        uWindowMinZ: { value: -2400 },
        uWindowMaxZ: { value: 600 },
        uWindowCenterX: { value: 0 },
        uDeepColor: { value: new THREE.Color(0x044b75) },
        uMidColor: { value: new THREE.Color(0x0882a3) },
        uShallowColor: { value: new THREE.Color(0x25c9cc) },
        uSkyHorizonColor: { value: new THREE.Color(0xdceeff) },
        uSkyZenithColor: { value: new THREE.Color(0x1354b5) },
        uSunColor: { value: new THREE.Color(0xfffcf2) },
        uFogColor: { value: new THREE.Color(0xdceeff) },
        uFogDensity: { value: 0.00018 },
        uSunGlitter: { value: 0.85 },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uWaveScale;
        varying vec3 vWorldPos;
        varying float vWaveHeight;

        vec3 gerstner(vec2 pos, vec2 dir, float steepness, float wavelength, float speed, float t) {
          float k = 6.2831853 / wavelength;
          float f = k * (dot(dir, pos) - speed * t);
          float a = steepness / k;
          return vec3(
            dir.x * (a * cos(f)),
            a * sin(f),
            dir.y * (a * cos(f))
          );
        }

        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vec2 wp = worldPos.xz;

          // Sum of 5 Gerstner waves: long swell + medium waves + small chop
          vec3 disp = vec3(0.0);
          disp += gerstner(wp, normalize(vec2(0.86, 0.51)), 0.14, 72.0, 7.2, uTime);
          disp += gerstner(wp, normalize(vec2(0.62, -0.78)), 0.11, 44.0, 5.8, uTime);
          disp += gerstner(wp, normalize(vec2(-0.45, 0.89)), 0.09, 26.0, 4.6, uTime);
          disp += gerstner(wp, normalize(vec2(0.95, -0.25)), 0.07, 15.0, 3.8, uTime);
          disp += gerstner(wp, normalize(vec2(-0.82, -0.57)), 0.05, 9.5, 3.1, uTime);

          worldPos.xyz += disp * uWaveScale;
          vWaveHeight = disp.y * uWaveScale;
          vWorldPos = worldPos.xyz;
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uWaveScale;
        uniform vec3 uSunDir;
        uniform sampler2D uCoastTex;
        uniform sampler2D uNormalMapA;
        uniform sampler2D uNormalMapB;
        uniform float uWindowMinZ;
        uniform float uWindowMaxZ;
        uniform float uWindowCenterX;
        uniform vec3 uDeepColor;
        uniform vec3 uMidColor;
        uniform vec3 uShallowColor;
        uniform vec3 uSkyHorizonColor;
        uniform vec3 uSkyZenithColor;
        uniform vec3 uSunColor;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        uniform float uSunGlitter;

        varying vec3 vWorldPos;
        varying float vWaveHeight;

        void main() {
          vec2 p = vWorldPos.xz;

          // Coastline depth lookup from Terrain's rolling 512x1 texture
          float spanZ = max(1.0, uWindowMaxZ - uWindowMinZ);
          float uZ = (vWorldPos.z - uWindowMinZ) / spanZ;
          float inWindow = step(0.0, uZ) * step(uZ, 1.0);
          vec4 coastSample = texture2D(uCoastTex, vec2(clamp(uZ, 0.0, 1.0), 0.5));
          float normX = coastSample.r + coastSample.g / 255.0;
          float roadX = (normX * 4800.0 - 2400.0) + uWindowCenterX;
          float roadY = coastSample.b * 64.0;
          float beachWeight = coastSample.a;

          float latOcean = roadX - vWorldPos.x - 6.8;
          float terrainH = -6.0;
          if (inWindow > 0.5) {
            if (latOcean <= 0.0) {
              terrainH = roadY + 12.0;
            } else if (latOcean < 200.0) {
              float t = latOcean / 200.0;
              float dropEnd = mix(0.36, 0.22, beachWeight);
              float dropBeach = smoothstep(0.015, dropEnd, t);
              float dropWater = smoothstep(0.48, 0.90, t);
              float beachH = 2.2;
              terrainH = mix(roadY, beachH, dropBeach);
              terrainH = mix(terrainH, -5.2, dropWater);
            }
          }
          float waterDepth = max(0.0, -terrainH);

          // Two scrolling procedural normal map layers
          vec2 uvA = p * 0.018 + vec2(uTime * 0.024, uTime * 0.015);
          vec2 uvB = p * 0.036 + vec2(-uTime * 0.019, uTime * 0.028);
          vec3 nA = texture2D(uNormalMapA, uvA).rgb * 2.0 - 1.0;
          vec3 nB = texture2D(uNormalMapB, uvB).rgb * 2.0 - 1.0;
          float normStrength = mix(0.18, 0.72, uWaveScale);
          vec3 N = normalize(vec3((nA.x + nB.x) * normStrength, 1.8, (nA.y + nB.y) * normStrength));

          vec3 V = normalize(cameraPosition - vWorldPos);
          vec3 R = reflect(-V, N);

          // Fresnel sky reflection (Schlick F0 = 0.02, kept restrained so water stays vivid blue-turquoise!)
          float fresnelBase = max(1.0 - max(dot(N, V), 0.0), 0.0001);
          float fresnel = clamp(0.02 + 0.88 * pow(fresnelBase, 4.5), 0.02, 0.78);
          vec3 skyRefl = mix(uSkyHorizonColor, uSkyZenithColor, clamp(R.y * 1.6 + 0.15, 0.0, 1.0));

          // Beer-Lambert depth-based absorption gradient: vivid turquoise shallow -> azure -> rich deep sea blue
          vec3 targetShallow = vec3(0.184, 0.827, 0.784); // #2FD3C8 sRGB-inspired bright turquoise
          vec3 targetMid = vec3(0.082, 0.588, 0.761);     // #1596C2 azure
          vec3 targetDeep = vec3(0.039, 0.310, 0.588);    // #0A4F96 deep sea blue
          // Blend live time-of-day luminance so night/dusk stays deep navy (never grey)
          float dayLuma = clamp(dot(uSkyHorizonColor, vec3(0.2126, 0.7152, 0.0722)) * 1.45, 0.18, 1.15);
          vec3 shallowCol = mix(uShallowColor, targetShallow * dayLuma, 0.72);
          vec3 midCol = mix(uMidColor, targetMid * dayLuma, 0.72);
          vec3 deepCol = mix(uDeepColor, targetDeep * dayLuma, 0.78);

          float absorb = 1.0 - exp(-waterDepth * 0.28);
          vec3 bodyColor = mix(shallowCol, midCol, smoothstep(0.0, 0.55, absorb));
          bodyColor = mix(bodyColor, deepCol, smoothstep(0.35, 1.0, absorb));

          // Subtle subsurface scattering turquoise glow on sunlit wave crests
          vec3 L = normalize(uSunDir);
          float sss = pow(max(dot(V, -L) + vWaveHeight * 0.65, 0.0), 3.0) * 0.22 * uWaveScale;
          bodyColor += shallowCol * sss * dayLuma;

          // Keep Fresnel sky reflection subtle at driving angles so water reads rich turquoise/blue, not grey
          float reflWeight = mix(0.46, 0.34, uWaveScale);
          vec3 color = mix(bodyColor, skyRefl, fresnel * reflWeight);

          // Gentle saturation boost (1.24x) before ACES Filmic so blues stay vivid Mediterranean
          float wLuma = dot(color, vec3(0.2126, 0.7152, 0.0722));
          color = mix(vec3(wLuma), color, 1.24);

          // Sun specular glitter path (warm highlight only in glitter, never washes out water colour)
          vec3 halfVec = L + V;
          float halfLen = length(halfVec);
          vec3 H = halfLen > 0.0001 ? halfVec / halfLen : vec3(0.0, 1.0, 0.0);
          float specDot = max(dot(N, H), 0.0001);
          float specTight = pow(specDot, 280.0) * 3.0 * uSunGlitter;
          float specBroad = pow(specDot, 36.0) * 0.26 * uSunGlitter;
          color += uSunColor * (specTight + specBroad);

          // Crisp white shoreline swash foam + offshore breaking wave crest line
          float shoreSwash = (1.0 - smoothstep(0.0, 1.6, waterDepth)) *
            smoothstep(0.15, 0.85, sin(waterDepth * 7.5 - uTime * 2.2 + nA.x * 2.4));
          float breaker1 = smoothstep(0.92, 0.99, sin(waterDepth * 1.4 - uTime * 1.6 + nB.y * 1.6)) *
            smoothstep(0.6, 1.8, waterDepth) * (1.0 - smoothstep(3.8, 5.2, waterDepth));
          float crestFoam = smoothstep(0.45, 0.95, vWaveHeight) * 0.6;
          float edgeFoam = (1.0 - smoothstep(0.0, 0.42, waterDepth)) * 0.92;
          float foam = clamp((shoreSwash * 0.85 + breaker1 * 0.75 + crestFoam + edgeFoam) * uWaveScale, 0.0, 1.0);
          foam *= step(terrainH, 0.25);

          vec3 foamColor = vec3(0.98, 0.99, 1.0);
          color = mix(color, foamColor, foam * 0.90);

          // Clean-air distance fog tinted softly to horizon blue (near/mid water stays nearly fog-free!)
          float dist = length(cameraPosition - vWorldPos);
          float fogFactor = smoothstep(280.0, 4200.0, dist) * (1.0 - exp(-uFogDensity * uFogDensity * dist * dist));
          color = mix(color, mix(uFogColor, uSkyHorizonColor, 0.5), clamp(fogFactor, 0.0, 0.88));
          color = clamp(color, 0.0, 20.0);
          if (!(color.r >= 0.0)) color.r = uFogColor.r;
          if (!(color.g >= 0.0)) color.g = uFogColor.g;
          if (!(color.b >= 0.0)) color.b = uFogColor.b;

          float alpha = smoothstep(-0.15, 0.18, waterDepth + foam * 0.15);
          gl_FragColor = vec4(color, clamp(alpha, 0.0, 1.0));
        }
      `,
    });

    this.mesh = new THREE.Mesh(this.nearGeo, this.material);
    this.mesh.position.y = 0;
    this.scene.add(this.mesh);

    this.farMesh = new THREE.Mesh(this.farGeo, this.material);
    this.farMesh.position.y = -0.05;
    this.scene.add(this.farMesh);
  }

  /**
   * Adjusts wave height smoothly: ~0.12 for calm Stage 1 Lago di Sera, 1.0 for Mediterranean coast.
   */
  public setWaveScale(scale: number): void {
    this.targetWaveScale = THREE.MathUtils.clamp(scale, 0.08, 1.2);
  }

  public applyLightingState(state: OceanLightingState): void {
    this.material.uniforms.uSunDir.value.copy(state.sunDir).normalize();
    this.material.uniforms.uDeepColor.value.copy(state.deepColor);
    this.material.uniforms.uMidColor.value.copy(state.midColor);
    this.material.uniforms.uShallowColor.value.copy(state.shallowColor);
    this.material.uniforms.uSkyHorizonColor.value.copy(state.horizonColor);
    this.material.uniforms.uSkyZenithColor.value.copy(state.zenithColor);
    this.material.uniforms.uSunColor.value.copy(state.sunColor);
    this.material.uniforms.uFogColor.value.copy(state.fogColor);
    this.material.uniforms.uFogDensity.value = state.fogDensity;
    this.material.uniforms.uSunGlitter.value = state.sunGlitter;
  }

  public syncCoastWindow(minZ: number, maxZ: number, centerX: number): void {
    this.material.uniforms.uWindowMinZ.value = minZ;
    this.material.uniforms.uWindowMaxZ.value = maxZ;
    this.material.uniforms.uWindowCenterX.value = centerX;
  }

  public update(elapsedSeconds: number, playerPos: THREE.Vector3): void {
    this.material.uniforms.uTime.value = elapsedSeconds;
    const cur = this.material.uniforms.uWaveScale.value as number;
    this.material.uniforms.uWaveScale.value = cur + (this.targetWaveScale - cur) * 0.04;

    const snapX = Math.floor(playerPos.x / 60) * 60;
    const snapZ = Math.floor(playerPos.z / 60) * 60;
    this.mesh.position.x = snapX;
    this.mesh.position.z = snapZ;
    this.farMesh.position.x = snapX;
    this.farMesh.position.z = snapZ;
  }

  public dispose(): void {
    this.scene.remove(this.mesh);
    this.scene.remove(this.farMesh);
    this.nearGeo.dispose();
    this.farGeo.dispose();
    this.normalMapA.dispose();
    this.normalMapB.dispose();
    this.material.dispose();
  }
}
