import assert from 'node:assert/strict';
import {
  createDriveInputState,
  resolveDriveInput,
  REVERSE_MAX_KMH,
} from '../src/vehicle/driveInput.ts';
import { VEHICLE_TUNING } from '../src/vehicle/tuning.ts';

const DT = 1 / 120;
const MASS = 1725;
const G = 9.81;
const CDA = 0.72;
const MAX_MU = 1.24;

function runStopSim(startKmh: number) {
  let v = startKmh / 3.6;
  let dist = 0;
  let t = 0;
  const ds = createDriveInputState();
  while (v > 0.05 && t < 15) {
    const drive = resolveDriveInput(ds, 0, 1, v, DT);
    const downforce = VEHICLE_TUNING.downforceCoeff * v * v;
    const maxBrakeForce = (MASS * G + downforce) * MAX_MU * 0.94;
    const brakeForce = -drive.brake * maxBrakeForce;
    const aeroDrag = -0.5 * 1.225 * CDA * v * v;
    const rollDrag = -0.015 * MASS * G;
    const fx = brakeForce + aeroDrag + rollDrag;
    v = Math.max(0, v + (fx / MASS) * DT);
    dist += v * DT;
    t += DT;
  }
  const avgG = (startKmh / 3.6) / (t * G);
  return { dist, t, avgG, inReverse: ds.inReverse };
}

// (a) 100 -> 0 km/h braking: ~33-37 m, average decel > 1.0 g, never enters reverse while stopping
{
  const r = runStopSim(100);
  console.log(`[BRAKE a] 100->0 km/h: dist=${r.dist.toFixed(1)} m, time=${r.t.toFixed(2)}s, avgG=${r.avgG.toFixed(2)}g`);
  assert.ok(r.dist >= 30 && r.dist <= 38, `Expected ~33-37 m, got ${r.dist.toFixed(1)} m`);
  assert.ok(r.avgG > 1.0, `Expected avg decel > 1.0 g, got ${r.avgG.toFixed(2)} g`);
  assert.equal(r.inReverse, false, 'Must not enter reverse while braking from 100 km/h');
}

// (b) 200 -> 0 km/h braking: ~125-150 m
{
  const r = runStopSim(200);
  console.log(`[BRAKE b] 200->0 km/h: dist=${r.dist.toFixed(1)} m, time=${r.t.toFixed(2)}s, avgG=${r.avgG.toFixed(2)}g`);
  assert.ok(r.dist >= 115 && r.dist <= 152, `Expected ~135-150 m, got ${r.dist.toFixed(1)} m`);
  assert.ok(r.avgG > 1.1, `Expected avg decel > 1.1 g from 200 km/h, got ${r.avgG.toFixed(2)} g`);
}

// (c) At rest, hold S: stays forward until 0.25 s, then shifts to R and caps at <= 36 km/h
{
  const ds = createDriveInputState();
  let v = 0;
  let shiftedAt = -1;
  let maxRevKmh = 0;
  for (let i = 0; i < 120 * 10; i++) {
    const drive = resolveDriveInput(ds, 0, 1, v, DT);
    assert.equal(drive.throttle, 0, 'Forward throttle must be 0 when holding S');
    if (drive.shiftedToReverse) shiftedAt = (i + 1) * DT;
    if (ds.inReverse) {
      const revMaxMs = REVERSE_MAX_KMH / 3.6;
      const ratio = Math.max(0, 1 - Math.abs(Math.min(0, v)) / revMaxMs);
      const fx = -drive.reverseThrottle * MASS * 5.2 * ratio;
      v += (fx / MASS) * DT;
      maxRevKmh = Math.max(maxRevKmh, -v * 3.6);
    }
  }
  console.log(`[BRAKE c/e] Hold S 10s: shiftedAt=${shiftedAt.toFixed(2)}s, maxRevKmh=${maxRevKmh.toFixed(1)} km/h`);
  assert.ok(shiftedAt >= 0.24 && shiftedAt <= 0.30, `Expected reverse shift at ~0.25s, got ${shiftedAt}`);
  assert.ok(maxRevKmh <= 36.0, `Expected reverse speed <= 36 km/h, got ${maxRevKmh}`);
}

// (d) In reverse moving at -15 km/h, hold W: brakes to stop, then shifts to forward after ~0.25 s
{
  const ds = createDriveInputState();
  ds.inReverse = true;
  let v = -15 / 3.6;
  let stopped = false;
  let shiftedForwardAt = -1;
  for (let i = 0; i < 120 * 2; i++) {
    const drive = resolveDriveInput(ds, 1, 0, v, DT);
    assert.equal(drive.reverseThrottle, 0, 'W must NEVER add reverse throttle!');
    if (drive.brake > 0) {
      v = Math.min(0, v + drive.brake * 11.5 * DT);
      if (Math.abs(v) < 0.05) stopped = true;
    }
    if (drive.shiftedToForward) {
      shiftedForwardAt = (i + 1) * DT;
      break;
    }
  }
  console.log(`[BRAKE d] W in reverse (-15 km/h): stopped=${stopped}, shiftedFwdAt=${shiftedForwardAt.toFixed(2)}s`);
  assert.equal(stopped, true, 'W must brake reverse motion to a stop');
  assert.equal(ds.inReverse, false, 'Holding W at rest must shift back to forward gear');
}

// (f) Quick 0.1 s tap of S at rest: stays out of reverse
{
  const ds = createDriveInputState();
  for (let i = 0; i < 12; i++) {
    resolveDriveInput(ds, 0, 1, 0, DT);
  }
  console.log(`[BRAKE f] 0.1s tap S at rest: inReverse=${ds.inReverse}`);
  assert.equal(ds.inReverse, false, 'Quick S tap must NOT shift into reverse');
}

// (g) Press W + S together at 80 km/h: brake wins, throttle cut to 0
{
  const ds = createDriveInputState();
  const res = resolveDriveInput(ds, 1, 1, 80 / 3.6, DT);
  console.log(`[BRAKE g] W+S together @ 80 km/h: throttle=${res.throttle}, brake=${res.brake}`);
  assert.equal(res.throttle, 0, 'Throttle must be cut when both W and S are held');
  assert.equal(res.brake, 1, 'Brake must win when both W and S are held');
}

// (h) Release both pedals at rest: autoHold keeps car stopped
{
  const ds = createDriveInputState();
  const res = resolveDriveInput(ds, 0, 0, 0, DT);
  console.log(`[BRAKE h] Pedals released at rest: autoHold=${res.autoHold}`);
  assert.equal(res.autoHold, true);
}

console.log('ALL BRAKE & REVERSE TESTS PASSED');
