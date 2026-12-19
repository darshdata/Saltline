import * as THREE from 'three';
import type { Terrain } from '../world/Terrain';

export interface OnFootInput {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  run: boolean;
  jump: boolean;
}

export const WALK_SPEED = 1.9;
export const RUN_SPEED = 5.2;
export const SWIM_SPEED = 1.45;
export const JUMP_VELOCITY = 4.6; // ~1.08 m apex
export const MAX_WALK_SLOPE_COS = Math.cos((45 * Math.PI) / 180);

/**
 * Procedural low-poly humanoid player character for On-Foot Mode
 * (fallback when `public/assets/characters/player.glb` is not supplied).
 *
 * Features:
 * - Procedural idle / walk / run / swim limb animation & body bob
 * - Grounded to Terrain.heightAt(x, z) with 45 deg slope limit & gravity
 * - Shallow water wading & deep water swimming float
 * - Optional night flashlight (SpotLight)
 * - Third-person orbit camera with terrain collision (never underground)
 */
export class PlayerCharacter {
  public readonly root = new THREE.Group();
  public readonly position = new THREE.Vector3();
  public yaw = 0;
  public cameraYaw = 0;
  public cameraPitch = 0.22;
  public isSwimming = false;
  public isJumping = false;
  public flashlightOn = false;

  private readonly bodyGroup = new THREE.Group();
  private readonly armL: THREE.Mesh;
  private readonly armR: THREE.Mesh;
  private readonly legL: THREE.Mesh;
  private readonly legR: THREE.Mesh;
  private readonly flashlight: THREE.SpotLight;
  private readonly flashTarget = new THREE.Object3D();

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  private verticalVel = 0;
  private horizSpeed = 0;
  private animPhase = 0;
  private readonly normalScratch = new THREE.Vector3(0, 1, 0);
  private readonly moveDir = new THREE.Vector3();
  private readonly camRight = new THREE.Vector3();
  private readonly desiredCamPos = new THREE.Vector3();
  private readonly lookTarget = new THREE.Vector3();
  private readonly onMouseMoveBound: (e: MouseEvent) => void;
  private readonly onMouseDownBound: (e: MouseEvent) => void;
  private readonly onMouseUpBound: () => void;
  private dragging = false;
  private lastMouseX = 0;
  private lastMouseY = 0;

  constructor(scene: THREE.Scene) {
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xe2b494, roughness: 0.72 });
    const jacketMat = new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.68 });
    const pantsMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.82 });
    const shoeMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.55 });
    const hairMat = new THREE.MeshStandardMaterial({ color: 0x2c221b, roughness: 0.9 });
    this.materials.push(skinMat, jacketMat, pantsMat, shoeMat, hairMat);

    const torsoGeo = new THREE.BoxGeometry(0.42, 0.56, 0.24);
    const headGeo = new THREE.BoxGeometry(0.26, 0.26, 0.26);
    const hairGeo = new THREE.BoxGeometry(0.28, 0.08, 0.28);
    const armGeo = new THREE.BoxGeometry(0.12, 0.52, 0.12);
    armGeo.translate(0, -0.22, 0);
    const legGeo = new THREE.BoxGeometry(0.15, 0.66, 0.15);
    legGeo.translate(0, -0.33, 0);
    const shoeGeo = new THREE.BoxGeometry(0.16, 0.09, 0.24);
    this.geometries.push(torsoGeo, headGeo, hairGeo, armGeo, legGeo, shoeGeo);

    const torso = new THREE.Mesh(torsoGeo, jacketMat);
    torso.position.y = 1.04;
    torso.castShadow = true;
    this.bodyGroup.add(torso);

    const head = new THREE.Mesh(headGeo, skinMat);
    head.position.y = 1.48;
    head.castShadow = true;
    this.bodyGroup.add(head);

    const hair = new THREE.Mesh(hairGeo, hairMat);
    hair.position.set(0, 1.63, 0);
    this.bodyGroup.add(hair);

    this.armL = new THREE.Mesh(armGeo, jacketMat);
    this.armL.position.set(-0.28, 1.26, 0);
    this.armL.castShadow = true;
    this.armR = new THREE.Mesh(armGeo, jacketMat);
    this.armR.position.set(0.28, 1.26, 0);
    this.armR.castShadow = true;
    this.bodyGroup.add(this.armL, this.armR);

    this.legL = new THREE.Mesh(legGeo, pantsMat);
    this.legL.position.set(-0.11, 0.72, 0);
    this.legL.castShadow = true;
    const shoeL = new THREE.Mesh(shoeGeo, shoeMat);
    shoeL.position.set(0, -0.66, 0.04);
    this.legL.add(shoeL);

    this.legR = new THREE.Mesh(legGeo, pantsMat);
    this.legR.position.set(0.11, 0.72, 0);
    this.legR.castShadow = true;
    const shoeR = new THREE.Mesh(shoeGeo, shoeMat);
    shoeR.position.set(0, -0.66, 0.04);
    this.legR.add(shoeR);
    this.bodyGroup.add(this.legL, this.legR);

    this.root.add(this.bodyGroup);

    // Optional night flashlight
    this.flashlight = new THREE.SpotLight(0xfff5db, 0, 26, Math.PI / 5, 0.45, 1.5);
    this.flashlight.position.set(0.18, 1.2, 0.15);
    this.flashTarget.position.set(0, 0.9, 6);
    this.root.add(this.flashlight, this.flashTarget);
    this.flashlight.target = this.flashTarget;

    this.root.visible = false;
    scene.add(this.root);

    this.onMouseDownBound = (e: MouseEvent) => {
      if (!this.root.visible) return;
      this.dragging = true;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
    };
    this.onMouseUpBound = () => {
      this.dragging = false;
    };
    this.onMouseMoveBound = (e: MouseEvent) => {
      if (!this.root.visible || !this.dragging) return;
      const dx = e.clientX - this.lastMouseX;
      const dy = e.clientY - this.lastMouseY;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      this.cameraYaw -= dx * 0.0065;
      this.cameraPitch = THREE.MathUtils.clamp(this.cameraPitch + dy * 0.005, -0.15, 0.95);
    };
    window.addEventListener('mousedown', this.onMouseDownBound);
    window.addEventListener('mouseup', this.onMouseUpBound);
    window.addEventListener('mousemove', this.onMouseMoveBound);
  }

  public setVisible(v: boolean): void {
    this.root.visible = v;
  }

  public toggleFlashlight(): boolean {
    this.flashlightOn = !this.flashlightOn;
    this.flashlight.intensity = this.flashlightOn ? 8.5 : 0;
    return this.flashlightOn;
  }

  public spawnBesideCar(carPos: THREE.Vector3, carQuat: THREE.Quaternion, terrain: Terrain, stageId: number): void {
    // Place ~2.8 m to the left (driver side) of the car, facing the car
    const side = new THREE.Vector3(-1, 0, 0).applyQuaternion(carQuat);
    this.position.copy(carPos).addScaledVector(side, 2.8);
    const groundY = stageId >= 5 ? Math.max(0, terrain.heightAt(this.position.x, this.position.z)) : terrain.heightAt(this.position.x, this.position.z);
    if (Math.abs(groundY - carPos.y) < 3.5) {
      this.position.y = groundY;
    } else {
      this.position.y = carPos.y;
    }
    this.yaw = Math.atan2(carPos.x - this.position.x, carPos.z - this.position.z);
    this.cameraYaw = this.yaw;
    this.verticalVel = 0;
    this.isJumping = false;
    this.isSwimming = false;
    this.root.position.copy(this.position);
    this.root.rotation.y = this.yaw;
  }

  public update(
    dt: number,
    elapsedSeconds: number,
    input: OnFootInput,
    terrain: Terrain,
    stageId: number,
    carPos: THREE.Vector3
  ): void {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    const fwdIn = (input.forward ? 1 : 0) - (input.backward ? 1 : 0);
    const sideIn = (input.right ? 1 : 0) - (input.left ? 1 : 0);

    // Move relative to orbit camera yaw
    const sinY = Math.sin(this.cameraYaw);
    const cosY = Math.cos(this.cameraYaw);
    this.moveDir.set(sinY, 0, cosY).multiplyScalar(fwdIn);
    this.camRight.set(-cosY, 0, sinY);
    this.moveDir.addScaledVector(this.camRight, sideIn);

    const hasMove = this.moveDir.lengthSq() > 0.01;
    if (hasMove) this.moveDir.normalize();

    const targetMax = this.isSwimming ? SWIM_SPEED : input.run ? RUN_SPEED : WALK_SPEED;
    const targetSpeed = hasMove ? targetMax : 0;
    this.horizSpeed += (targetSpeed - this.horizSpeed) * Math.min(1, 10 * safeDt);

    if (hasMove) {
      const nextX = this.position.x + this.moveDir.x * this.horizSpeed * safeDt;
      const nextZ = this.position.z + this.moveDir.z * this.horizSpeed * safeDt;

      // Simple parked car capsule collision (radius 1.45 m)
      const dxC = nextX - carPos.x;
      const dzC = nextZ - carPos.z;
      const blockedByCar = dxC * dxC + dzC * dzC < 1.45 * 1.45 && Math.abs(this.position.y - carPos.y) < 2.2;

      // Slope limit (45 deg)
      terrain.normalAt(nextX, nextZ, this.normalScratch);
      const slopeOk = this.isSwimming || this.normalScratch.y >= MAX_WALK_SLOPE_COS;

      if (!blockedByCar && slopeOk) {
        this.position.x = nextX;
        this.position.z = nextZ;
      }

      const targetYaw = Math.atan2(this.moveDir.x, this.moveDir.z);
      let dYaw = targetYaw - this.yaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      this.yaw += dYaw * Math.min(1, 11 * safeDt);
    }

    // Ground & water handling
    const terrainY = terrain.heightAt(this.position.x, this.position.z);
    const inSea = stageId >= 5 && terrainY < -1.15;
    this.isSwimming = inSea;

    if (this.isSwimming) {
      const waveY =
        Math.sin(this.position.x * 0.075 + this.position.z * 0.045 - elapsedSeconds * 1.15) * 0.25;
      this.position.y = waveY - 0.85;
      this.verticalVel = 0;
      this.isJumping = false;
    } else {
      if (input.jump && !this.isJumping) {
        this.verticalVel = JUMP_VELOCITY;
        this.isJumping = true;
      }
      if (this.isJumping) {
        this.verticalVel -= 9.81 * safeDt;
        this.position.y += this.verticalVel * safeDt;
        if (this.position.y <= terrainY) {
          this.position.y = terrainY;
          this.verticalVel = 0;
          this.isJumping = false;
        }
      } else {
        this.position.y += (terrainY - this.position.y) * Math.min(1, 18 * safeDt);
      }
    }

    this.root.position.copy(this.position);
    this.root.rotation.y = this.yaw;

    // Procedural limb animation
    const speedRatio = Math.min(1, this.horizSpeed / RUN_SPEED);
    if (this.isSwimming) {
      this.animPhase += safeDt * 4.5;
      this.armL.rotation.x = Math.sin(this.animPhase) * 1.15 - 0.6;
      this.armR.rotation.x = -Math.sin(this.animPhase) * 1.15 - 0.6;
      this.legL.rotation.x = Math.sin(this.animPhase * 1.5) * 0.45;
      this.legR.rotation.x = -Math.sin(this.animPhase * 1.5) * 0.45;
      this.bodyGroup.rotation.x = 0.72;
    } else if (this.horizSpeed > 0.15) {
      const freq = input.run ? 11.5 : 6.8;
      this.animPhase += safeDt * freq;
      const swing = (0.35 + speedRatio * 0.55) * Math.sin(this.animPhase);
      this.armL.rotation.x = swing;
      this.armR.rotation.x = -swing;
      this.legL.rotation.x = -swing;
      this.legR.rotation.x = swing;
      this.bodyGroup.position.y = Math.abs(Math.sin(this.animPhase)) * (input.run ? 0.08 : 0.04);
      this.bodyGroup.rotation.x = 0;
    } else {
      this.armL.rotation.x *= 0.85;
      this.armR.rotation.x *= 0.85;
      this.legL.rotation.x *= 0.85;
      this.legR.rotation.x *= 0.85;
      this.bodyGroup.position.y = Math.sin(elapsedSeconds * 1.8) * 0.015;
      this.bodyGroup.rotation.x = 0;
    }
  }

  public updateCamera(camera: THREE.PerspectiveCamera, terrain: Terrain, dt: number): void {
    const dist = 4.6;
    const horiz = Math.cos(this.cameraPitch) * dist;
    const vert = Math.sin(this.cameraPitch) * dist + 1.6;
    this.desiredCamPos.set(
      this.position.x - Math.sin(this.cameraYaw) * horiz,
      this.position.y + vert,
      this.position.z - Math.cos(this.cameraYaw) * horiz
    );
    const camGround = terrain.heightAt(this.desiredCamPos.x, this.desiredCamPos.z) + 0.7;
    if (this.desiredCamPos.y < camGround) this.desiredCamPos.y = camGround;

    camera.position.lerp(this.desiredCamPos, Math.min(1, 10 * Math.max(0.001, dt)));
    this.lookTarget.set(this.position.x, this.position.y + 1.35, this.position.z);
    camera.lookAt(this.lookTarget);
  }

  public dispose(scene: THREE.Scene): void {
    window.removeEventListener('mousedown', this.onMouseDownBound);
    window.removeEventListener('mouseup', this.onMouseUpBound);
    window.removeEventListener('mousemove', this.onMouseMoveBound);
    scene.remove(this.root);
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
  }
}
