import * as THREE from 'three';
import { HighwaySpline, ROUTE_LENGTH } from '../world/HighwaySpline';
import { AIDifficulty } from './GameState';

export interface AIOpponent {
  index: number;
  name: string;
  colorHex: number;
  root: THREE.Group;
  distance: number;
  lateralOffset: number;
  speed: number;
  baseSkill: number;
  mistakeTimer: number;
  mistakeOffset: number;
  position: THREE.Vector3;
}

export interface RaceStandings {
  playerPosition: number; // 1..6
  gapToLeaderSec: number;
  opponents: AIOpponent[];
}

const AI_ROSTER = [
  { name: 'L. Conti', colorHex: 0xc92a2a, skill: 1.03 },
  { name: 'M. Lindqvist', colorHex: 0x1c7ed6, skill: 0.99 },
  { name: 'R. Moreau', colorHex: 0xe6a117, skill: 0.96 },
  { name: 'K. Takahashi', colorHex: 0xe9ecef, skill: 0.93 },
  { name: 'E. Novak', colorHex: 0x2b8a3e, skill: 0.90 },
];

/**
 * 5 AI race opponents following a curvature-aware Passo Sera racing line:
 * - Looks ahead along the spline to brake before corners & target apex offsets
 * - 3 difficulty levels (easy / medium / hard)
 * - Subtle rubber-banding, slipstream boost, collision avoidance & occasional mistakes
 */
export class RaceAI {
  public readonly opponents: AIOpponent[] = [];
  private readonly scene: THREE.Scene;
  private readonly spline: HighwaySpline;
  private readonly group = new THREE.Group();
  private active = false;
  private difficulty: AIDifficulty = 'medium';

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  // Zero-alloc scratch objects
  private readonly sPos = new THREE.Vector3();
  private readonly sTan = new THREE.Vector3();
  private readonly sRight = new THREE.Vector3();
  private readonly sNorm = new THREE.Vector3();
  private readonly sNegTan = new THREE.Vector3();
  private readonly sBasis = new THREE.Matrix4();
  private readonly sDelta = new THREE.Vector3();

  constructor(scene: THREE.Scene, spline: HighwaySpline) {
    this.scene = scene;
    this.spline = spline;

    const bodyGeo = new THREE.BoxGeometry(1.94, 0.66, 4.42);
    const cabinGeo = new THREE.BoxGeometry(1.56, 0.50, 1.95);
    const tireGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.25, 10);
    tireGeo.rotateZ(Math.PI / 2);
    const wingGeo = new THREE.BoxGeometry(1.86, 0.08, 0.26);
    this.geometries.push(bodyGeo, cabinGeo, tireGeo, wingGeo);

    const glassMat = new THREE.MeshStandardMaterial({ color: 0x0d141d, roughness: 0.12, metalness: 0.35 });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.9 });
    const tailMat = new THREE.MeshBasicMaterial({ color: 0xff2233 });
    const headMat = new THREE.MeshBasicMaterial({ color: 0xfff3d1 });
    this.materials.push(glassMat, tireMat, tailMat, headMat);

    const lightGeo = new THREE.BoxGeometry(0.36, 0.12, 0.06);
    this.geometries.push(lightGeo);

    for (let i = 0; i < AI_ROSTER.length; i++) {
      const cfg = AI_ROSTER[i];
      const paintMat = new THREE.MeshStandardMaterial({
        color: cfg.colorHex,
        metalness: 0.6,
        roughness: 0.24,
      });
      this.materials.push(paintMat);

      const root = new THREE.Group();
      const body = new THREE.Mesh(bodyGeo, paintMat);
      body.position.y = 0.56;
      body.castShadow = true;
      root.add(body);

      const cabin = new THREE.Mesh(cabinGeo, glassMat);
      cabin.position.set(0, 1.02, 0.15);
      root.add(cabin);

      const wing = new THREE.Mesh(wingGeo, paintMat);
      wing.position.set(0, 1.02, 2.02);
      root.add(wing);

      for (const wx of [-0.9, 0.9]) {
        for (const wz of [-1.34, 1.34]) {
          const w = new THREE.Mesh(tireGeo, tireMat);
          w.position.set(wx, 0.34, wz);
          root.add(w);
        }
      }
      for (const lx of [-0.64, 0.64]) {
        const hl = new THREE.Mesh(lightGeo, headMat);
        hl.position.set(lx, 0.60, -2.22);
        const tl = new THREE.Mesh(lightGeo, tailMat);
        tl.position.set(lx, 0.64, 2.22);
        root.add(hl, tl);
      }

      this.group.add(root);
      this.opponents.push({
        index: i,
        name: cfg.name,
        colorHex: cfg.colorHex,
        root,
        distance: 0,
        lateralOffset: i % 2 === 0 ? -2.6 : 2.6,
        speed: 0,
        baseSkill: cfg.skill,
        mistakeTimer: 0,
        mistakeOffset: 0,
        position: new THREE.Vector3(),
      });
    }

    this.group.visible = false;
    this.scene.add(this.group);
  }

  public setActive(active: boolean): void {
    this.active = active;
    this.group.visible = active;
  }

  public isActive(): boolean {
    return this.active;
  }

  public setupGrid(startDistance: number, difficulty: AIDifficulty): void {
    this.difficulty = difficulty;
    const baseD = Math.max(12, startDistance);
    for (let i = 0; i < this.opponents.length; i++) {
      const opp = this.opponents[i];
      // Staggered 2-by-2 starting grid just ahead of player (player starts P6!)
      const row = Math.floor(i / 2);
      const col = i % 2 === 0 ? -2.6 : 2.6;
      opp.distance = Math.min(ROUTE_LENGTH - 20, baseD + 9 + (2 - row) * 9.5 + (i % 2) * 3.2);
      opp.lateralOffset = col;
      opp.speed = 0;
      opp.mistakeTimer = 0;
      opp.mistakeOffset = 0;
      this.syncTransform(opp);
    }
  }

  public update(dt: number, playerDistance: number, playerSpeed: number, racing: boolean): void {
    if (!this.active) return;

    const diffMult = this.difficulty === 'easy' ? 0.80 : this.difficulty === 'hard' ? 1.07 : 0.94;

    for (let i = 0; i < this.opponents.length; i++) {
      const opp = this.opponents[i];
      if (!racing) {
        this.syncTransform(opp);
        continue;
      }

      // Look ahead ~45m for curvature braking & apex offset
      const lookSample = this.spline.sampleAtDistance(
        Math.min(ROUTE_LENGTH, opp.distance + 45),
        this.sPos,
        this.sTan,
        this.sRight,
        this.sNorm
      );
      const curv = Math.abs(lookSample.curvature);
      const maxCornerSpeed = curv > 0.0005 ? Math.sqrt(18.5 / curv) : 64;

      // Occasional subtle human mistake
      if (opp.mistakeTimer > 0) {
        opp.mistakeTimer = Math.max(0, opp.mistakeTimer - dt);
      } else if (Math.random() < 0.0008 && curv > 0.003) {
        opp.mistakeTimer = 1.4;
        opp.mistakeOffset = (Math.random() - 0.5) * 2.2;
      }

      // Subtle rubber-banding keeps racing packs engaging
      const gap = opp.distance - playerDistance;
      const rubber = THREE.MathUtils.clamp(-gap * 0.0006, -0.07, 0.08);

      // Slipstream boost if drafting within 28m behind another opponent or player
      let drafting = gap < -4 && gap > -28 ? 0.05 : 0;
      for (let j = 0; j < this.opponents.length; j++) {
        if (i === j) continue;
        const g2 = this.opponents[j].distance - opp.distance;
        if (g2 > 4 && g2 < 26) drafting = 0.04;
      }

      const targetSpeed = THREE.MathUtils.clamp(
        Math.min(60, maxCornerSpeed) * opp.baseSkill * diffMult * (1 + rubber + drafting) * (opp.mistakeTimer > 0 ? 0.86 : 1),
        14,
        64
      );
      const accelRate = opp.speed < targetSpeed ? 14 : 22;
      opp.speed += Math.sign(targetSpeed - opp.speed) * Math.min(Math.abs(targetSpeed - opp.speed), accelRate * dt);

      // Finish slowdown
      if (opp.distance >= ROUTE_LENGTH - 12) {
        opp.speed = Math.max(0, opp.speed - 28 * dt);
      }
      opp.distance = Math.min(ROUTE_LENGTH - 4, opp.distance + opp.speed * dt);

      // Racing line apex offset toward inside of turns
      const apex = THREE.MathUtils.clamp(lookSample.curvature * 420, -3.4, 3.4);
      const targetLat = THREE.MathUtils.clamp(apex + (opp.mistakeTimer > 0 ? opp.mistakeOffset : 0), -(lookSample.roadHalfWidth - 1.5), lookSample.roadHalfWidth - 1.5);
      opp.lateralOffset += (targetLat - opp.lateralOffset) * Math.min(1, 2.5 * dt);

      // Keep simple separation vs other AI cars
      for (let j = 0; j < this.opponents.length; j++) {
        if (i === j) continue;
        const other = this.opponents[j];
        if (Math.abs(other.distance - opp.distance) < 6 && Math.abs(other.lateralOffset - opp.lateralOffset) < 2.2) {
          opp.lateralOffset += (opp.lateralOffset >= other.lateralOffset ? 1 : -1) * 1.8 * dt;
        }
      }

      // Avoid unused warning while subtly acknowledging player speed in draft
      void playerSpeed;

      this.syncTransform(opp);
    }
  }

  public resolvePlayerCollision(
    playerPos: THREE.Vector3,
    outImpulse: THREE.Vector3
  ): number {
    if (!this.active) return 0;
    outImpulse.set(0, 0, 0);
    let maxImpact = 0;
    const minDistSq = 2.55 * 2.55;
    for (let i = 0; i < this.opponents.length; i++) {
      const opp = this.opponents[i];
      this.sDelta.subVectors(playerPos, opp.position);
      this.sDelta.y *= 0.35;
      const dSq = this.sDelta.lengthSq();
      if (dSq > 1e-4 && dSq < minDistSq) {
        const d = Math.sqrt(dSq);
        this.sDelta.divideScalar(d);
        outImpulse.addScaledVector(this.sDelta, 9.5);
        maxImpact = 0.65;
      }
    }
    return maxImpact;
  }

  public getStandings(playerDistance: number): RaceStandings {
    let ahead = 0;
    let leaderDist = playerDistance;
    for (let i = 0; i < this.opponents.length; i++) {
      const d = this.opponents[i].distance;
      if (d > playerDistance) ahead++;
      if (d > leaderDist) leaderDist = d;
    }
    return {
      playerPosition: ahead + 1,
      gapToLeaderSec: Math.max(0, (leaderDist - playerDistance) / 38),
      opponents: this.opponents,
    };
  }

  private syncTransform(opp: AIOpponent): void {
    const s = this.spline.sampleAtDistance(opp.distance, this.sPos, this.sTan, this.sRight, this.sNorm);
    opp.position.copy(this.sPos).addScaledVector(this.sRight, opp.lateralOffset);
    opp.root.position.copy(opp.position);
    this.sNegTan.copy(this.sTan).negate();
    this.sBasis.makeBasis(this.sRight, this.sNorm, this.sNegTan);
    opp.root.quaternion.setFromRotationMatrix(this.sBasis);
    void s;
  }

  public dispose(): void {
    this.scene.remove(this.group);
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
  }
}
