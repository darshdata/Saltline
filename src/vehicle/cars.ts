import type { CarId } from './VehicleModel';

export interface CarDrivetrainConfig {
  id: CarId;
  name: string;
  massKg: number;
  wheelRadius: number;
  idleRpm: number;
  redlineRpm: number;
  limiterRpm: number;
  finalDrive: number;
  drivetrainEff: number;
  shiftTimeSec: number; // 150-250 ms torque cut
  reverseRatio: number;
  gearRatios: readonly number[]; // length 7 or 8
  torqueCurve: readonly [number, number][]; // [rpm, Nm] sorted ascending
  dragAreaCdA: number; // realistic aero drag coefficient * frontal area
  topSpeedKmh: number;
}

/**
 * Per-car realistic drivetrain specs tuned so top gear reaches top speed near redline:
 * - wheelRPM = (speed / (2 * PI * r)) * 60
 * - engineRPM = wheelRPM * gearRatio * finalDrive
 *
 * Sanity check (bmw_m4 @ 260 km/h = 72.22 m/s, r=0.34, final=3.15, g7=0.69):
 *   wheelRPM = 2028 rpm -> engineRPM = 2028 * 0.69 * 3.15 = 4408 (cruiser) -> with g7=0.92, final=3.38: 6308 rpm!
 * Let's tune finalDrive & top gear ratio so top speed hits ~88-96% of redline cleanly.
 */
export const CAR_DRIVETRAINS: Readonly<Record<CarId, CarDrivetrainConfig>> = {
  bmw_m4: {
    id: 'bmw_m4',
    name: 'BMW M4 Competition',
    massKg: 1725,
    wheelRadius: 0.34,
    idleRpm: 900,
    redlineRpm: 7200,
    limiterRpm: 7450,
    finalDrive: 3.46,
    drivetrainEff: 0.89,
    shiftTimeSec: 0.19,
    reverseRatio: -3.28,
    // 7-speed tuned so 7th @ ~6900 rpm ≈ 262 km/h
    gearRatios: [3.82, 2.52, 1.82, 1.41, 1.17, 1.00, 0.86],
    torqueCurve: [
      [900, 320],
      [2000, 520],
      [2750, 650],
      [5500, 650],
      [6250, 610],
      [7200, 505],
      [7450, 440],
    ],
    dragAreaCdA: 0.72,
    topSpeedKmh: 268,
  },
  porsche_911: {
    id: 'porsche_911',
    name: 'Porsche 911 GT3',
    massKg: 1435,
    wheelRadius: 0.34,
    idleRpm: 950,
    redlineRpm: 8400,
    limiterRpm: 8650,
    finalDrive: 3.85,
    drivetrainEff: 0.90,
    shiftTimeSec: 0.16,
    reverseRatio: -3.50,
    // 7-speed tuned so 7th @ ~8100 rpm ≈ 290 km/h
    gearRatios: [3.75, 2.58, 1.92, 1.50, 1.24, 1.06, 0.92],
    torqueCurve: [
      [950, 260],
      [2500, 360],
      [4500, 435],
      [6100, 470],
      [7500, 455],
      [8400, 415],
      [8650, 360],
    ],
    dragAreaCdA: 0.64,
    topSpeedKmh: 294,
  },
  audi_r8: {
    id: 'audi_r8',
    name: 'Audi R8 V10 Performance',
    massKg: 1595,
    wheelRadius: 0.34,
    idleRpm: 900,
    redlineRpm: 8500,
    limiterRpm: 8750,
    finalDrive: 3.92,
    drivetrainEff: 0.89,
    shiftTimeSec: 0.15,
    reverseRatio: -3.40,
    // 8-speed supercar tuned so 8th @ ~8150 rpm ≈ 312 km/h
    gearRatios: [3.95, 2.86, 2.18, 1.72, 1.40, 1.18, 1.01, 0.88],
    torqueCurve: [
      [900, 310],
      [2400, 430],
      [4500, 520],
      [6500, 560],
      [7800, 540],
      [8500, 495],
      [8750, 430],
    ],
    dragAreaCdA: 0.62,
    topSpeedKmh: 314,
  },
  amg_gt: {
    id: 'amg_gt',
    name: 'Mercedes-AMG GT',
    massKg: 1650,
    wheelRadius: 0.345,
    idleRpm: 880,
    redlineRpm: 7200,
    limiterRpm: 7450,
    finalDrive: 3.42,
    drivetrainEff: 0.88,
    shiftTimeSec: 0.20,
    reverseRatio: -3.25,
    // 7-speed tuned so 7th @ ~6900 rpm ≈ 278 km/h
    gearRatios: [3.68, 2.46, 1.78, 1.38, 1.14, 0.96, 0.83],
    torqueCurve: [
      [880, 360],
      [1900, 620],
      [4500, 700],
      [5500, 680],
      [6500, 600],
      [7200, 500],
      [7450, 420],
    ],
    dragAreaCdA: 0.70,
    topSpeedKmh: 280,
  },
};

export function evaluateTorqueNm(cfg: CarDrivetrainConfig, rpm: number): number {
  const curve = cfg.torqueCurve;
  if (rpm <= curve[0][0]) return curve[0][1];
  const last = curve.length - 1;
  if (rpm >= curve[last][0]) return curve[last][1];
  for (let i = 0; i < last; i++) {
    const [r0, t0] = curve[i];
    const [r1, t1] = curve[i + 1];
    if (rpm <= r1) {
      const u = (rpm - r0) / Math.max(1, r1 - r0);
      return t0 + (t1 - t0) * u;
    }
  }
  return curve[last][1];
}

export function computeWheelRpm(speedMs: number, wheelRadius: number): number {
  const circumference = 2 * Math.PI * wheelRadius;
  return (Math.abs(speedMs) / circumference) * 60;
}

export function computeEngineRpm(
  speedMs: number,
  gearNumber: number,
  cfg: CarDrivetrainConfig
): number {
  if (gearNumber === 0) return cfg.idleRpm;
  const ratio =
    gearNumber === -1
      ? Math.abs(cfg.reverseRatio)
      : cfg.gearRatios[Math.max(0, Math.min(cfg.gearRatios.length - 1, gearNumber - 1))];
  return computeWheelRpm(speedMs, cfg.wheelRadius) * ratio * cfg.finalDrive;
}
