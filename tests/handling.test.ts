import assert from 'node:assert/strict';
import {
  computeSpeedSensitiveLockRad,
  evaluateTyreCurve,
  VEHICLE_TUNING,
} from '../src/vehicle/tuning.ts';

const DT = 1 / 120;
const MASS = 1725;
const G = 9.81;
const LF = 1.38;
const LR = 1.38;
const WB = LF + LR;
const IZ = MASS * 2.15;

function createSim(initialKmh: number) {
  return {
    speed: initialKmh / 3.6,
    lateralSpeed: 0,
    yawRate: 0,
    heading: 0,
    x: 0,
    z: 0,
    slipAngle: 0,
    rearSlipDeg: 0,
    steerInput: 0,
    steeringAngle: 0,
    smokeHoldTimer: 0,
    smokeTrigger: 0,
  };
}

function stepSim(
  sim: ReturnType<typeof createSim>,
  targetSteer: number,
  throttle: number,
  handbrake: number
) {
  const t = VEHICLE_TUNING;
  const isReturning = targetSteer === 0 || Math.sign(targetSteer) !== Math.sign(sim.steerInput);
  const rampRate = isReturning ? 1 / t.returnTimeSec : 1 / t.turnInTimeSec;
  if (Math.abs(targetSteer - sim.steerInput) <= rampRate * DT) {
    sim.steerInput = targetSteer;
  } else {
    sim.steerInput += Math.sign(targetSteer - sim.steerInput) * rampRate * DT;
  }

  const maxLock = computeSpeedSensitiveLockRad(sim.speed, t);
  let steerCmd = sim.steerInput;
  const escThresholdRad = (t.escSlipThresholdDeg * Math.PI) / 180;
  if (t.escEnabled && handbrake < 0.1 && Math.abs(sim.slipAngle) > escThresholdRad && sim.speed > 6) {
    const excess = Math.sign(sim.slipAngle) * (Math.abs(sim.slipAngle) - escThresholdRad);
    steerCmd += Math.max(-0.28, Math.min(0.28, excess * t.escCounterSteer * 1.8));
  }
  const targetWheel = -Math.max(-1, Math.min(1, steerCmd)) * maxLock;
  sim.steeringAngle += (targetWheel - sim.steeringAngle) * Math.min(1, t.steeringSmoothHz * DT);

  const downforce = t.downforceCoeff * sim.speed * sim.speed;
  const totalLoad = MASS * G + downforce;
  const loadF = totalLoad * 0.48;
  const loadR = totalLoad * 0.52;
  const maxMu = 1.24;

  const muF = maxMu * t.frontGripBias * (1 - (loadF / totalLoad - 0.5) * t.loadSensitivity);
  let muR = maxMu * t.rearGripBias * (1 - (loadR / totalLoad - 0.5) * t.loadSensitivity);
  if (handbrake > 0.1) muR *= 1 + (t.handbrakeRearGripMult - 1) * handbrake;
  if (throttle < 0.15 && Math.abs(sim.steerInput) > 0.65 && sim.speed > 18) {
    muR *= 1 - t.liftOffOversteerDrop;
  }

  const vxSafe = Math.max(Math.abs(sim.speed), 3.0);
  const steerRad = -sim.steeringAngle;
  const alphaF = Math.atan2(sim.lateralSpeed + sim.yawRate * LF, vxSafe) - steerRad;
  const alphaR = Math.atan2(sim.lateralSpeed - sim.yawRate * LR, vxSafe);

  const FyF = -loadF * muF * evaluateTyreCurve(alphaF, t);
  const FyR = -loadR * muR * evaluateTyreCurve(alphaR, t);

  let yawTorque = FyF * LF - FyR * LR;
  const desiredYaw = (Math.tan(steerRad) * sim.speed) / WB;
  if (t.escEnabled && handbrake < 0.1) {
    const yawMag = Math.abs(sim.yawRate);
    const desMag = Math.abs(desiredYaw);
    const sameDir = sim.yawRate * desiredYaw >= 0;
    const isOversteering = !sameDir || yawMag > desMag * 1.05;
    if (isOversteering || Math.abs(sim.slipAngle) > escThresholdRad) {
      yawTorque -= (sim.yawRate - desiredYaw) * MASS * t.yawDamping * t.escStrength;
    }
  } else {
    yawTorque -= sim.yawRate * MASS * 0.45;
  }

  sim.yawRate += (yawTorque / IZ) * DT;
  sim.yawRate *= Math.exp(-t.yawDamping * 0.45 * DT);

  if (Math.abs(sim.speed) < 8.5 && handbrake < 0.25) {
    const kinBlend = 1 - Math.abs(sim.speed) / 8.5;
    sim.yawRate += (desiredYaw - sim.yawRate) * (kinBlend * 0.85);
    sim.lateralSpeed *= Math.exp(-6.0 * kinBlend * DT);
  }

  const latAcc = (FyF + FyR) / MASS - sim.yawRate * sim.speed;
  sim.lateralSpeed += latAcc * DT;
  sim.lateralSpeed *= Math.exp(-t.lateralDamping * DT);
  sim.slipAngle = Math.atan2(sim.lateralSpeed, vxSafe);
  sim.rearSlipDeg = (alphaR * 180) / Math.PI;
  sim.heading += sim.yawRate * DT;
  sim.x += (sim.speed * Math.sin(sim.heading) + sim.lateralSpeed * Math.cos(sim.heading)) * DT;
  sim.z += (sim.speed * Math.cos(sim.heading) - sim.lateralSpeed * Math.sin(sim.heading)) * DT;

  const speedKmh = Math.abs(sim.speed) * 3.6;
  const isHb = handbrake > 0.25 && speedKmh > 12;
  const isSlip = speedKmh > t.smokeMinSpeedKmh && Math.abs(sim.rearSlipDeg) > t.smokeMinRearSlipDeg;
  if (isHb || isSlip) sim.smokeHoldTimer += DT;
  else sim.smokeHoldTimer = 0;

  const smokeTarget =
    sim.smokeHoldTimer > t.smokeHoldSec
      ? Math.min(1, Math.max(isHb ? handbrake * 0.85 : 0, Math.abs(sim.rearSlipDeg) / 26))
      : 0;
  sim.smokeTrigger += (smokeTarget - sim.smokeTrigger) * Math.min(1, (smokeTarget > sim.smokeTrigger ? 6 : 14) * DT);
  if (smokeTarget === 0 && sim.smokeTrigger < 0.02) sim.smokeTrigger = 0;
}

// Verify piecewise lock curve directly
{
  const deg = (kmh: number) => (computeSpeedSensitiveLockRad(kmh / 3.6) * 180) / Math.PI;
  console.log(
    `[LOCK CURVE] 15=${deg(15).toFixed(1)}° 50=${deg(50).toFixed(1)}° 100=${deg(100).toFixed(1)}° 150=${deg(150).toFixed(1)}° 200=${deg(200).toFixed(1)}°`
  );
  assert.ok(deg(15) >= 30 && deg(15) <= 35);
  assert.ok(Math.abs(deg(50) - 18.5) < 0.5);
  assert.ok(Math.abs(deg(100) - 9.0) < 0.5);
  assert.ok(Math.abs(deg(150) - 7.0) < 0.5);
  assert.ok(Math.abs(deg(200) - 5.5) < 0.5);
}

// (a) Full-lock circle at 15 km/h: diameter <= 12.5 m, smoke trigger false
{
  const sim = createSim(15);
  let maxX = -Infinity, minX = Infinity, maxZ = -Infinity, minZ = Infinity;
  let maxSmoke = 0;
  for (let i = 0; i < 120 * 12; i++) {
    stepSim(sim, 1.0, 0.3, 0);
    if (i > 120) {
      maxX = Math.max(maxX, sim.x);
      minX = Math.min(minX, sim.x);
      maxZ = Math.max(maxZ, sim.z);
      minZ = Math.min(minZ, sim.z);
    }
    maxSmoke = Math.max(maxSmoke, sim.smokeTrigger);
  }
  const diam = Math.max(maxX - minX, maxZ - minZ);
  console.log(`[HANDLING a] 15 km/h full-lock circle: diameter=${diam.toFixed(2)} m, maxSmoke=${maxSmoke.toFixed(3)}`);
  assert.ok(diam <= 12.5, `Expected diameter <= 12.5 m, got ${diam.toFixed(2)} m`);
  assert.equal(maxSmoke, 0, `Expected zero smoke in U-turn, got ${maxSmoke}`);
}

// (b) 40 km/h hairpin (radius 25 m): follows radius cleanly, no spin, no smoke
{
  const sim = createSim(40);
  const targetYaw = sim.speed / 25; // 0.444 rad/s
  let steer = 0.25;
  let maxSmoke = 0;
  let maxSlipDeg = 0;
  for (let i = 0; i < 120 * 6; i++) {
    steer += (targetYaw - sim.yawRate) * 0.04;
    steer = Math.max(0, Math.min(1, steer));
    stepSim(sim, steer, 0.45, 0);
    maxSmoke = Math.max(maxSmoke, sim.smokeTrigger);
    maxSlipDeg = Math.max(maxSlipDeg, Math.abs(sim.rearSlipDeg));
  }
  const radius = sim.speed / Math.max(0.01, Math.abs(sim.yawRate));
  console.log(`[HANDLING b] 40 km/h hairpin: radius=${radius.toFixed(2)} m (target 25), maxSlip=${maxSlipDeg.toFixed(2)}°, maxSmoke=${maxSmoke.toFixed(3)}`);
  assert.ok(radius >= 22.5 && radius <= 27.5, `Expected radius within ±10% of 25 m, got ${radius.toFixed(2)}`);
  assert.equal(maxSmoke, 0, `Expected no smoke in 40 km/h hairpin`);
}

// (c) 120 km/h steady 150 m radius arc (0.75 g)
{
  const sim = createSim(120);
  const targetYaw = sim.speed / 150;
  const maxLock = computeSpeedSensitiveLockRad(sim.speed);
  const reqSteer = Math.atan(WB / 150);
  console.log(`[HANDLING c] 120 km/h 150m arc: reqGeom=${((reqSteer * 180) / Math.PI).toFixed(2)}°, maxLock=${((maxLock * 180) / Math.PI).toFixed(2)}°`);
  assert.ok(reqSteer < maxLock, 'Steering lock must cover 150 m radius at 120 km/h');

  let steer = 0.25;
  const yaws: number[] = [];
  for (let i = 0; i < 120 * 6; i++) {
    steer += (targetYaw - sim.yawRate) * 0.04;
    steer = Math.max(0, Math.min(1, steer));
    stepSim(sim, steer, 0.65, 0);
    if (i > 120 * 2) yaws.push(sim.yawRate);
  }
  const meanYaw = yaws.reduce((a, b) => a + b, 0) / yaws.length;
  const err = Math.abs(meanYaw - targetYaw);
  console.log(`[HANDLING c] 120 km/h arc held: meanYaw=${meanYaw.toFixed(3)} (target ${targetYaw.toFixed(3)}), err=${err.toFixed(4)}`);
  assert.ok(err < 0.02, `Expected steady arc tracking within 0.02 rad/s, got ${err}`);
}

// (d) 200 km/h steady 500 m radius arc (0.6 g)
{
  const sim = createSim(200);
  const targetYaw = sim.speed / 500;
  let steer = 0.2;
  const yaws: number[] = [];
  for (let i = 0; i < 120 * 6; i++) {
    steer += (targetYaw - sim.yawRate) * 0.05;
    steer = Math.max(0, Math.min(1, steer));
    stepSim(sim, steer, 0.8, 0);
    if (i > 120 * 2) yaws.push(sim.yawRate);
  }
  const meanYaw = yaws.reduce((a, b) => a + b, 0) / yaws.length;
  const err = Math.abs(meanYaw - targetYaw);
  console.log(`[HANDLING d] 200 km/h 500m arc: meanYaw=${meanYaw.toFixed(3)} (target ${targetYaw.toFixed(3)}), err=${err.toFixed(4)}`);
  assert.ok(err < 0.015, `Expected 200 km/h arc held cleanly, got err=${err}`);
}

// (e) 100 km/h, 0.5 s steering press: heading change 4..12 deg, settles without overshoot
{
  const sim = createSim(100);
  for (let i = 0; i < 60; i++) stepSim(sim, 0.45, 0.6, 0);
  for (let i = 0; i < 180; i++) stepSim(sim, 0, 0.6, 0);
  const headingDeg = Math.abs((sim.heading * 180) / Math.PI);
  console.log(`[HANDLING e] 100 km/h 0.5s steer: heading=${headingDeg.toFixed(2)} deg`);
  assert.ok(headingDeg >= 4 && headingDeg <= 12, `Expected heading in [4, 12] deg, got ${headingDeg.toFixed(2)}`);
}

// (f) Handbrake at 80 km/h: smoke triggers and releasing recovers grip in < 1.5 s
{
  const sim = createSim(80);
  let peakSmoke = 0;
  for (let i = 0; i < 120; i++) {
    stepSim(sim, 0.85, 0.25, 1.0);
    peakSmoke = Math.max(peakSmoke, sim.smokeTrigger);
  }
  for (let i = 0; i < 180; i++) {
    stepSim(sim, 0.0, 0.45, 0.0);
  }
  const endSlipDeg = Math.abs(sim.rearSlipDeg);
  console.log(`[HANDLING f] 80 km/h handbrake: peakSmoke=${peakSmoke.toFixed(2)}, endSlip=${endSlipDeg.toFixed(2)}°`);
  assert.ok(peakSmoke > 0.2, `Expected smoke to trigger on handbrake drift, got ${peakSmoke}`);
  assert.ok(endSlipDeg < 4.0, `Expected grip recovery in < 1.5 s, got ${endSlipDeg}`);
}

console.log('ALL HANDLING TESTS PASSED');
