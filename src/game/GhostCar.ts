import * as THREE from 'three';
import { HighwaySpline } from '../world/HighwaySpline';
import { GhostSample } from './GameState';

/**
 * Translucent glowing Time Trial ghost car that records the player's run
 * and smoothly interpolates playback of the saved personal-best run.
 */
export class GhostCar {
  public readonly root = new THREE.Group();
  private readonly scene: THREE.Scene;
  private readonly spline: HighwaySpline;

  private playback: GhostSample[] | null = null;
  private recording: GhostSample[] = [];
  private recordAccum = 0;
  private playbackCursor = 0;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly ghostMat: THREE.MeshBasicMaterial;

  private readonly sPos = new THREE.Vector3();
  private readonly sTan = new THREE.Vector3();
  private readonly sRight = new THREE.Vector3();
  private readonly sNorm = new THREE.Vector3();
  private readonly sNegTan = new THREE.Vector3();
  private readonly sBasis = new THREE.Matrix4();

  constructor(scene: THREE.Scene, spline: HighwaySpline) {
    this.scene = scene;
    this.spline = spline;

    this.ghostMat = new THREE.MeshBasicMaterial({
      color: 0x62e6ff,
      transparent: true,
      opacity: 0.30,
      depthWrite: false,
    });

    const bodyGeo = new THREE.BoxGeometry(1.94, 0.66, 4.42);
    const cabinGeo = new THREE.BoxGeometry(1.54, 0.50, 1.9);
    this.geometries.push(bodyGeo, cabinGeo);

    const body = new THREE.Mesh(bodyGeo, this.ghostMat);
    body.position.y = 0.56;
    const cabin = new THREE.Mesh(cabinGeo, this.ghostMat);
    cabin.position.set(0, 1.02, 0.14);
    this.root.add(body, cabin);

    this.root.visible = false;
    this.scene.add(this.root);
  }

  public startRun(bestGhost: GhostSample[] | null): void {
    this.playback = bestGhost && bestGhost.length > 2 ? bestGhost : null;
    this.recording = [];
    this.recordAccum = 0;
    this.playbackCursor = 0;
    this.root.visible = this.playback !== null;
  }

  public hide(): void {
    this.root.visible = false;
  }

  public getCurrentDistance(): number | null {
    if (!this.root.visible || !this.playback) return null;
    const idx = Math.min(this.playback.length - 1, this.playbackCursor);
    return this.playback[idx].s;
  }

  public getRecordedGhost(): GhostSample[] {
    return this.recording;
  }

  public update(dt: number, raceTime: number, playerS: number, playerLat: number): void {
    // Record player ghost every 0.25s (keeps localStorage tiny!)
    this.recordAccum += dt;
    if (this.recordAccum >= 0.25) {
      this.recordAccum = 0;
      this.recording.push({ t: Number(raceTime.toFixed(2)), s: Number(playerS.toFixed(2)), lat: Number(playerLat.toFixed(2)), yaw: 0 });
    }

    // Interpolated playback
    if (!this.playback || this.playback.length < 2) {
      this.root.visible = false;
      return;
    }

    while (this.playbackCursor < this.playback.length - 2 && this.playback[this.playbackCursor + 1].t < raceTime) {
      this.playbackCursor++;
    }
    const a = this.playback[this.playbackCursor];
    const b = this.playback[Math.min(this.playback.length - 1, this.playbackCursor + 1)];
    const span = Math.max(0.001, b.t - a.t);
    const t = THREE.MathUtils.clamp((raceTime - a.t) / span, 0, 1);

    const s = THREE.MathUtils.lerp(a.s, b.s, t);
    const lat = THREE.MathUtils.lerp(a.lat, b.lat, t);

    this.spline.sampleAtDistance(s, this.sPos, this.sTan, this.sRight, this.sNorm);
    this.root.position.copy(this.sPos).addScaledVector(this.sRight, lat);
    this.sNegTan.copy(this.sTan).negate();
    this.sBasis.makeBasis(this.sRight, this.sNorm, this.sNegTan);
    this.root.quaternion.setFromRotationMatrix(this.sBasis);
    this.root.visible = true;
  }

  public dispose(): void {
    this.scene.remove(this.root);
    for (const g of this.geometries) g.dispose();
    this.ghostMat.dispose();
  }
}
