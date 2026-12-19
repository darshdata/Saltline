import * as THREE from 'three';

/**
 * Layered Distant Alpine Mountain Backdrop (3 draw calls total!).
 * Renders 3 concentric ridged-noise peak rings at 3.2 km, 5.0 km, and 7.6 km
 * with rock/snow shading and clean-air atmospheric blue tint so the horizon
 * is framed by real soaring Italian Alps from every alpine bend.
 */
export class MountainBackdrop {
  public readonly group = new THREE.Group();
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.MeshBasicMaterial[] = [];

  constructor(scene: THREE.Scene) {
    const rings = [
      { radius: 3200, baseY: -350, height: 1150, segs: 96, rockCol: 0x5c6f88, snowCol: 0xdcebf7, seed: 1.3 },
      { radius: 5000, baseY: -450, height: 1620, segs: 96, rockCol: 0x7692b3, snowCol: 0xe6f1fa, seed: 4.7 },
      { radius: 7600, baseY: -550, height: 2100, segs: 96, rockCol: 0x98b5d4, snowCol: 0xf0f6fc, seed: 9.1 },
    ];

    for (const r of rings) {
      const geo = buildRidgeRingGeometry(r.radius, r.baseY, r.height, r.segs, r.seed, r.rockCol, r.snowCol);
      const mat = new THREE.MeshBasicMaterial({
        vertexColors: true,
        side: THREE.DoubleSide,
        fog: true,
        depthWrite: true,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.geometries.push(geo);
      this.materials.push(mat);
    }

    scene.add(this.group);
  }

  public setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  /**
   * Follows active player XZ and tracks alpine elevation; smoothly hides at the open sea horizon.
   */
  public update(playerPos: THREE.Vector3, stageId: number): void {
    const show = stageId <= 4;
    this.group.visible = show;
    if (!show) return;
    this.group.position.set(playerPos.x, playerPos.y - 240, playerPos.z);
  }

  public dispose(): void {
    this.group.parent?.remove(this.group);
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
  }
}

function buildRidgeRingGeometry(
  radius: number,
  baseY: number,
  maxH: number,
  segs: number,
  seed: number,
  rockHex: number,
  snowHex: number
): THREE.BufferGeometry {
  const positions = new Float32Array((segs + 1) * 2 * 3);
  const colors = new Float32Array((segs + 1) * 2 * 3);
  const indices: number[] = [];

  const rockCol = new THREE.Color(rockHex);
  const snowCol = new THREE.Color(snowHex);
  const tmpCol = new THREE.Color();

  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const ang = u * Math.PI * 2;
    const x = Math.cos(ang) * radius;
    const z = Math.sin(ang) * radius;

    // Periodic multi-octave sharp alpine ridgeline silhouette
    const p1 = 1 - Math.abs(Math.sin(ang * 3.0 + seed));
    const p2 = 1 - Math.abs(Math.sin(ang * 7.0 - seed * 1.7));
    const p3 = 1 - Math.abs(Math.sin(ang * 13.0 + seed * 2.3));
    const p4 = 1 - Math.abs(Math.sin(ang * 23.0 - seed * 0.9));
    const hNorm = Math.pow(p1 * 0.48 + p2 * 0.28 + p3 * 0.16 + p4 * 0.08, 1.45);
    const topY = baseY + maxH * (0.28 + hNorm * 0.72);

    const v0 = i * 2;
    const v1 = v0 + 1;

    positions[v0 * 3] = x;
    positions[v0 * 3 + 1] = baseY;
    positions[v0 * 3 + 2] = z;

    positions[v1 * 3] = x;
    positions[v1 * 3 + 1] = topY;
    positions[v1 * 3 + 2] = z;

    colors[v0 * 3] = rockCol.r * 0.85;
    colors[v0 * 3 + 1] = rockCol.g * 0.85;
    colors[v0 * 3 + 2] = rockCol.b * 0.85;

    const snowMix = THREE.MathUtils.smoothstep(hNorm, 0.42, 0.78);
    tmpCol.copy(rockCol).lerp(snowCol, snowMix);
    colors[v1 * 3] = tmpCol.r;
    colors[v1 * 3 + 1] = tmpCol.g;
    colors[v1 * 3 + 2] = tmpCol.b;
  }

  for (let i = 0; i < segs; i++) {
    const v0 = i * 2;
    indices.push(v0, v0 + 1, v0 + 2, v0 + 1, v0 + 3, v0 + 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(indices);
  return geo;
}
