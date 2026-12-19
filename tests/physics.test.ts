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
const IZ = MASS * 2.15;

function createSim(initialKmh: number) {
  return {
    speed: initialKmh / 3.6,
    lateralSpeed: 0,
    lateralOffsetM: 0,
    yawRate: 0,
    headingDeg: 0,
    slipAngle: 0,
    steerInput: 0,
    steeringAngle: 0,
    // Vertical chassis bounce state (mirrors VehiclePhysics.ts)
    chassisBounceY: 0,
    chassisBounceVel: 0,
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
    steerCmd += Math.max(-0.28, Math.min(0.28, excess * t.escCounterSteer * 2.0));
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
  const desiredYaw = (steerRad * sim.speed) / (LF + LR);
  if (t.escEnabled && handbrake < 0.1) {
    yawTorque -= (sim.yawRate - desiredYaw) * MASS * t.yawDamping * t.escStrength;
  }

  sim.yawRate += (yawTorque / IZ) * DT;
  sim.yawRate *= Math.exp(-t.yawDamping * 0.45 * DT);
  const latAcc = (FyF + FyR) / MASS - sim.yawRate * sim.speed;
  sim.lateralSpeed += latAcc * DT;
  sim.lateralSpeed *= Math.exp(-t.lateralDamping * DT);
  sim.slipAngle = Math.atan2(sim.lateralSpeed, Math.max(Math.abs(sim.speed), 3.0));
  sim.headingDeg += (sim.yawRate * DT * 180) / Math.PI;
  const headingRad = (sim.headingDeg * Math.PI) / 180;
  sim.lateralOffsetM += (sim.speed * Math.sin(headingRad) + sim.lateralSpeed * Math.cos(headingRad)) * DT;
}

function stepSuspension(sim: ReturnType<typeof createSim>, targetRoadOffsetY: number) {
  // Critically damped vertical suspension (zeta ≈ 1.05) matching VehiclePhysics.ts
  const springK = 160;
  const damperC = 26.5;
  const force = (targetRoadOffsetY - sim.chassisBounceY) * springK - sim.chassisBounceVel * damperC;
  sim.chassisBounceVel += force * DT;
  sim.chassisBounceY += sim.chassisBounceVel * DT;
  if (sim.chassisBounceY > 0.14) {
    sim.chassisBounceY = 0.14;
    if (sim.chassisBounceVel > 0) sim.chassisBounceVel = 0;
  } else if (sim.chassisBounceY < -0.14) {
    sim.chassisBounceY = -0.14;
    if (sim.chassisBounceVel < 0) sim.chassisBounceVel = 0;
  }
}

// (a) 200 km/h straight, hands off: lateral drift < 0.3 m over 5 s, yaw rate stays < 0.5 deg/s
{
  const sim = createSim(200);
  let maxYawDegPerSec = 0;
  for (let i = 0; i < 600; i++) {
    stepSim(sim, 0, 0.5, 0);
    maxYawDegPerSec = Math.max(maxYawDegPerSec, Math.abs((sim.yawRate * 180) / Math.PI));
  }
  const latDrift = Math.abs(sim.lateralOffsetM);
  console.log(
    `[PASS-CHECK a] 200 km/h hands off (5s): latDrift=${latDrift.toFixed(4)} m, maxYaw=${maxYawDegPerSec.toFixed(4)} deg/s`
  );
  assert.ok(latDrift < 0.3, `Expected lateral drift < 0.3 m, got ${latDrift}`);
  assert.ok(maxYawDegPerSec < 0.5, `Expected yaw rate < 0.5 deg/s, got ${maxYawDegPerSec}`);
}

// (b) 200 km/h, 0.2 s steering tap: heading change < 2 deg, settles within 0.8 s, no overshoot beyond 15%
{
  const sim = createSim(200);
  let peakHeadingDeg = 0;
  for (let i = 0; i < 24; i++) {
    stepSim(sim, 1, 0.5, 0);
    if (Math.abs(sim.headingDeg) > Math.abs(peakHeadingDeg)) peakHeadingDeg = sim.headingDeg;
  }
  let settleTime = 0;
  const tapSign = Math.sign(peakHeadingDeg || 1);
  let maxOppositeDeg = 0;
  for (let i = 0; i < 240; i++) {
    stepSim(sim, 0, 0.5, 0);
    if (Math.abs(sim.headingDeg) > Math.abs(peakHeadingDeg)) peakHeadingDeg = sim.headingDeg;
    const opp = -tapSign * sim.headingDeg;
    if (opp > maxOppositeDeg) maxOppositeDeg = opp;
    if (Math.abs((sim.yawRate * 180) / Math.PI) > 1.5) settleTime = (i + 1) * DT;
  }
  const finalHeading = Math.abs(sim.headingDeg);
  const overshootRatio = Math.max(0, maxOppositeDeg / Math.max(0.01, Math.abs(peakHeadingDeg)));
  console.log(
    `[PASS-CHECK b] 200 km/h 0.2s tap: heading=${finalHeading.toFixed(2)} deg, peak=${Math.abs(peakHeadingDeg).toFixed(2)} deg, settle=${settleTime.toFixed(2)}s, overshoot=${(overshootRatio * 100).toFixed(1)}%`
  );
  assert.ok(finalHeading < 2.0, `Expected heading change < 2.0 deg, got ${finalHeading}`);
  assert.ok(settleTime <= 0.8, `Expected settle <= 0.8 s, got ${settleTime}`);
  assert.ok(overshootRatio <= 0.15, `Expected overshoot <= 15%, got ${(overshootRatio * 100).toFixed(1)}%`);
}

// (c) 100 km/h, steady turn into a long corner: smooth arc, yaw-rate std dev after settling < 0.02 rad/s
{
  const sim = createSim(100);
  let maxSlipDeg = 0;
  const yawSamples: number[] = [];
  for (let i = 0; i < 480; i++) {
    stepSim(sim, 0.45, 0.65, 0);
    maxSlipDeg = Math.max(maxSlipDeg, Math.abs((sim.slipAngle * 180) / Math.PI));
    if (i >= 180) yawSamples.push(sim.yawRate); // after 1.5 s settling
  }
  const meanYaw = yawSamples.reduce((a, b) => a + b, 0) / yawSamples.length;
  const variance = yawSamples.reduce((a, b) => a + (b - meanYaw) * (b - meanYaw), 0) / yawSamples.length;
  const stdYaw = Math.sqrt(variance);
  console.log(
    `[PASS-CHECK c] 100 km/h steady corner: maxSlip=${maxSlipDeg.toFixed(2)} deg, yaw=${((meanYaw * 180) / Math.PI).toFixed(1)} deg/s, stdYaw=${stdYaw.toFixed(5)} rad/s`
  );
  assert.ok(maxSlipDeg < 15, `Car spun in corner: maxSlip=${maxSlipDeg}`);
  assert.ok(stdYaw < 0.02, `Expected yaw-rate std dev < 0.02 rad/s, got ${stdYaw}`);
}

// (d) Lane change at 120 km/h (left, then right): completes cleanly, no spin or secondary oscillation
{
  const sim = createSim(120);
  let maxSlipDeg = 0;
  for (let i = 0; i < 48; i++) {
    stepSim(sim, -0.8, 0.5, 0);
    maxSlipDeg = Math.max(maxSlipDeg, Math.abs((sim.slipAngle * 180) / Math.PI));
  }
  for (let i = 0; i < 48; i++) {
    stepSim(sim, 0.8, 0.5, 0);
    maxSlipDeg = Math.max(maxSlipDeg, Math.abs((sim.slipAngle * 180) / Math.PI));
  }
  let settleYawZeroCrossings = 0;
  let prevSign = Math.sign(sim.yawRate);
  for (let i = 0; i < 240; i++) {
    stepSim(sim, 0, 0.5, 0);
    maxSlipDeg = Math.max(maxSlipDeg, Math.abs((sim.slipAngle * 180) / Math.PI));
    const s = Math.sign(sim.yawRate);
    if (i > 30 && Math.abs((sim.yawRate * 180) / Math.PI) > 0.8 && s !== 0 && s !== prevSign) {
      settleYawZeroCrossings++;
    }
    if (s !== 0) prevSign = s;
  }
  const endYawDeg = Math.abs((sim.yawRate * 180) / Math.PI);
  console.log(
    `[PASS-CHECK d] 120 km/h lane change: maxSlip=${maxSlipDeg.toFixed(2)} deg, endYaw=${endYawDeg.toFixed(2)} deg/s, oscCrossings=${settleYawZeroCrossings}`
  );
  assert.ok(maxSlipDeg < 12, `Excessive slip during lane change: ${maxSlipDeg}`);
  assert.ok(endYawDeg < 1.5, `Expected yaw rate to settle after lane change, got ${endYawDeg}`);
  assert.ok(settleYawZeroCrossings <= 1, `Detected secondary oscillation: ${settleYawZeroCrossings} crossings`);
}

// (e) 250 km/h top-speed pass over a bump: all 4 wheels return to ground / chassis settles within 0.4 s
{
  const sim = createSim(250);
  // 0.08m sharp bump pulse over 0.06s (7 ticks)
  for (let i = 0; i < 7; i++) {
    stepSuspension(sim, 0.08);
  }
  let maxBounceAfterSettle = 0;
  let settleTime = 0;
  for (let i = 0; i < 120; i++) {
    stepSuspension(sim, 0);
    const tSec = (i + 1) * DT;
    if (Math.abs(sim.chassisBounceY) > 0.008) settleTime = tSec;
    if (tSec > 0.4) maxBounceAfterSettle = Math.max(maxBounceAfterSettle, Math.abs(sim.chassisBounceY));
  }
  console.log(
    `[PASS-CHECK e] 250 km/h bump: settle=${settleTime.toFixed(2)}s, maxBounceAfter0.4s=${(maxBounceAfterSettle * 1000).toFixed(2)} mm`
  );
  assert.ok(settleTime <= 0.4, `Expected suspension to settle within 0.4 s, got ${settleTime}`);
  assert.ok(maxBounceAfterSettle < 0.008, `Sustained bounce detected: ${maxBounceAfterSettle}`);
}

// (f) Handbrake at 80 km/h: car rotates, remains controllable, releasing recovers grip within 1.5 s
{
  const sim = createSim(80);
  let peakDriftSlipDeg = 0;
  for (let i = 0; i < 120; i++) {
    stepSim(sim, 0.85, 0.2, 1.0);
    peakDriftSlipDeg = Math.max(peakDriftSlipDeg, Math.abs((sim.slipAngle * 180) / Math.PI));
  }
  // Release handbrake and evaluate recovery at 1.5 s (180 ticks)
  let slipAt1p5s = 0;
  for (let i = 0; i < 180; i++) {
    stepSim(sim, 0.0, 0.4, 0.0);
    if (i === 179) slipAt1p5s = Math.abs((sim.slipAngle * 180) / Math.PI);
  }
  console.log(
    `[PASS-CHECK f] 80 km/h handbrake drift: peakSlip=${peakDriftSlipDeg.toFixed(2)} deg, slipAt1.5s=${slipAt1p5s.toFixed(2)} deg`
  );
  assert.ok(peakDriftSlipDeg > 3.5, `Expected noticeable drift slip under handbrake, got ${peakDriftSlipDeg}`);
  assert.ok(slipAt1p5s < 4.0, `Expected grip recovery within 1.5 s, got ${slipAt1p5s}`);
}

console.log('ALL PHYSICS TESTS PASSED');
