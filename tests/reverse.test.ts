import assert from 'node:assert/strict';
import {
  createDriveInputState,
  resolveDriveInput,
  REVERSE_MAX_KMH,
} from '../src/vehicle/driveInput.ts';

const DT = 1 / 120;
const MASS = 1725;
const G = 9.81;

function stepReversePhysics(
  ds: ReturnType<typeof createDriveInputState>,
  speed: number,
  w: number,
  s: number,
  slopeGrad = 0
): { speed: number; gear: 'R' | 'N' | '1'; brake: number; revThr: number; fwdThr: number } {
  const drive = resolveDriveInput(ds, w, s, speed, DT);
  const absSpeed = Math.abs(speed);
  let fx = -MASS * G * slopeGrad;
  if (drive.throttle > 0.01 && !ds.inReverse) {
    fx += drive.throttle * MASS * 7.0;
  } else if (drive.reverseThrottle > 0.01 && ds.inReverse) {
    const revMaxMs = REVERSE_MAX_KMH / 3.6;
    const revRatio = Math.max(0, 1 - Math.abs(Math.min(0, speed)) / revMaxMs);
    fx -= drive.reverseThrottle * MASS * 5.2 * revRatio;
  } else if (absSpeed > 0.6) {
    fx -= Math.sign(speed) * MASS * 1.1;
  }
  if (drive.brake > 0.01 && absSpeed > 0.08) {
    fx -= Math.sign(speed) * drive.brake * MASS * 11.5;
  }
  if (absSpeed > 0.05) {
    fx -= Math.sign(speed) * (0.015 * MASS * G + 160);
  }
  let next = speed + (fx / MASS) * DT;
  next = Math.max(-(REVERSE_MAX_KMH / 3.6) - 0.5, Math.min(80, next));
  if (drive.autoHold && Math.abs(G * slopeGrad) < 1.2) next = 0;

  // Mirror fixed VehiclePhysics.updateGearboxAndRpm(): never wipe driveState.inReverse!
  const gear: 'R' | 'N' | '1' = ds.inReverse || next < -0.4 ? 'R' : next < 0.2 && drive.throttle < 0.05 ? 'N' : '1';
  return { speed: next, gear, brake: drive.brake, revThr: drive.reverseThrottle, fwdThr: drive.throttle };
}

// (a) From 0 km/h, hold S: shifts to R after ~0.25 s, >= 8 km/h after 2 s, reaches ~30-35 km/h within 10 s
{
  const ds = createDriveInputState();
  let speed = 0;
  let gear: 'R' | 'N' | '1' = 'N';
  let kmhAt2s = 0;
  let shiftedAt = -1;

  for (let i = 0; i < 120 * 10; i++) {
    const r = stepReversePhysics(ds, speed, 0, 1);
    speed = r.speed;
    gear = r.gear;
    if (gear === 'R' && shiftedAt < 0) shiftedAt = (i + 1) * DT;
    if (i === 120 * 2 - 1) kmhAt2s = -speed * 3.6;
    assert.equal(r.fwdThr, 0);
  }
  const kmhAt10s = -speed * 3.6;
  console.log(`[REVERSE a] shiftedAt=${shiftedAt.toFixed(2)}s, @2s=${kmhAt2s.toFixed(1)} km/h, @10s=${kmhAt10s.toFixed(1)} km/h, gear=${gear}`);
  assert.ok(shiftedAt >= 0.24 && shiftedAt <= 0.30);
  assert.ok(kmhAt2s >= 8.0, `Expected >= 8 km/h after 2s, got ${kmhAt2s.toFixed(1)}`);
  assert.ok(kmhAt10s >= 30.0 && kmhAt10s <= 36.0, `Expected 30-36 km/h at 10s, got ${kmhAt10s.toFixed(1)}`);
  assert.equal(gear, 'R');
}

// (b) In R at -20 km/h, hold W: brakes to 0, then shifts to gear 1 and moves forward
{
  const ds = createDriveInputState();
  ds.inReverse = true;
  let speed = -20 / 3.6;
  let gear: 'R' | 'N' | '1' = 'R';
  for (let i = 0; i < 120 * 2; i++) {
    const r = stepReversePhysics(ds, speed, 1, 0);
    speed = r.speed;
    gear = r.gear;
    assert.equal(r.revThr, 0);
  }
  console.log(`[REVERSE b] W from -20 km/h (2s): finalSpeed=${(speed * 3.6).toFixed(1)} km/h, gear=${gear}`);
  assert.equal(gear, '1');
  assert.ok(speed > 2.0);
}

// (c) In R with both pedals released at -20 km/h: coasts to stop and stays stopped
{
  const ds = createDriveInputState();
  ds.inReverse = true;
  let speed = -20 / 3.6;
  for (let i = 0; i < 120 * 8; i++) {
    speed = stepReversePhysics(ds, speed, 0, 0).speed;
  }
  console.log(`[REVERSE c] Coast in R from -20 km/h: finalSpeed=${(speed * 3.6).toFixed(2)} km/h`);
  assert.ok(Math.abs(speed) < 0.1);
}

// (d) 10% uphill slope in reverse still moves backward
{
  const ds = createDriveInputState();
  let speed = 0;
  for (let i = 0; i < 120 * 3; i++) {
    speed = stepReversePhysics(ds, speed, 0, 1, -0.10).speed;
  }
  console.log(`[REVERSE h] 10% uphill reverse (3s): speed=${(-speed * 3.6).toFixed(1)} km/h`);
  assert.ok(-speed * 3.6 > 10.0);
}

console.log('ALL REVERSE TESTS PASSED');
