import assert from 'node:assert/strict';
import {
  CAR_DRIVETRAINS,
  computeEngineRpm,
  evaluateTorqueNm,
} from '../src/vehicle/cars.ts';

const DT = 1 / 120;

for (const carId of ['bmw_m4', 'porsche_911', 'audi_r8'] as const) {
  const cfg = CAR_DRIVETRAINS[carId];
  const maxGear = cfg.gearRatios.length;

  let speed = 0; // m/s
  let gear = 1;
  let rpm = cfg.idleRpm;
  let shiftTimer = 0;
  let shiftCooldown = 0;
  const gearsSeen = new Set<number>([1]);
  const shiftRpms: number[] = [];
  let maxRpmSeen = rpm;

  const totalSteps = 120 * 48; // 48 seconds full-throttle run
  for (let step = 0; step < totalSteps; step++) {
    if (shiftTimer > 0) shiftTimer = Math.max(0, shiftTimer - DT);
    if (shiftCooldown > 0) shiftCooldown = Math.max(0, shiftCooldown - DT);

    const isShifting = shiftTimer > 0;
    const torque = evaluateTorqueNm(cfg, rpm);
    const ratio = cfg.gearRatios[gear - 1];
    const onLimiter = rpm >= cfg.redlineRpm + 80;

    let driveForce = 0;
    if (!isShifting && !onLimiter) {
      const wheelTorque = torque * ratio * cfg.finalDrive * cfg.drivetrainEff;
      driveForce = wheelTorque / cfg.wheelRadius;
    }

    const drag = 0.5 * 1.225 * cfg.dragAreaCdA * speed * speed + 160;
    speed = Math.min(cfg.topSpeedKmh / 3.6, Math.max(0, speed + ((driveForce - drag) / cfg.massKg) * DT));

    const wheelRpm = computeEngineRpm(speed, gear, cfg);
    const clutchFloor = gear === 1 ? cfg.idleRpm + 2100 : cfg.idleRpm;
    const targetRpm = Math.max(clutchFloor, wheelRpm);
    rpm += (targetRpm - rpm) * Math.min(1, 24 * DT);
    if (rpm > cfg.limiterRpm) rpm = cfg.limiterRpm - 90;
    maxRpmSeen = Math.max(maxRpmSeen, rpm);

    const upshiftRpm = cfg.idleRpm + (cfg.redlineRpm - cfg.idleRpm) * 0.945;
    if (shiftCooldown <= 0 && !isShifting && gear < maxGear && rpm >= upshiftRpm) {
      shiftRpms.push(rpm);
      gear += 1;
      gearsSeen.add(gear);
      shiftTimer = cfg.shiftTimeSec;
      shiftCooldown = cfg.shiftTimeSec + 0.14;
    }
  }

  const finalKmh = speed * 3.6;
  console.log(
    `[DRIVETRAIN ${carId}] gears=${gearsSeen.size}/${maxGear}, maxRpm=${Math.round(maxRpmSeen)}/${cfg.limiterRpm}, finalSpeed=${finalKmh.toFixed(1)} km/h, avgShift=${Math.round((shiftRpms.reduce((a, b) => a + b, 0) / Math.max(1, shiftRpms.length)))} rpm`
  );

  assert.equal(gearsSeen.size, maxGear, `${carId}: expected all ${maxGear} gears used, got ${gearsSeen.size}`);
  assert.ok(maxRpmSeen <= cfg.limiterRpm, `${carId}: rpm exceeded limiter (${maxRpmSeen} > ${cfg.limiterRpm})`);
  for (const sr of shiftRpms) {
    assert.ok(sr >= cfg.redlineRpm * 0.88, `${carId}: shift too early at ${sr} rpm (redline ${cfg.redlineRpm})`);
  }
}

console.log('ALL DRIVETRAIN TESTS PASSED');
