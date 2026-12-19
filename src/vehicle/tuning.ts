/**
 * Centralized arcade-sim vehicle tuning constants (Forza Horizon feel).
 * Editable live at runtime via the F6 Tuning Panel.
 */
export interface VehicleTuning {
  // Speed-sensitive front wheel steering lock curve
  lowSpeedLockDeg: number; // 0-40 km/h max lock (~30 deg)
  lowSpeedKmh: number;
  highSpeedLockDeg: number; // 180 km/h max lock (~3-4 deg)
  highSpeedKmh: number;
  ultraSpeedLockDeg: number; // 250+ km/h max lock

  // Steering input smoothing (keyboard ramp)
  turnInTimeSec: number; // ~0.25 s to full command
  returnTimeSec: number; // ~0.15 s faster return to centre
  steeringSmoothHz: number; // internal wheel-angle filter rate

  // Saturating tyre model (peak at ~6-8 deg, plateau at ~88%)
  tyreStiffnessB: number;
  tyreShapeC: number;
  tyrePlateauRatio: number;
  loadSensitivity: number;
  frontGripBias: number; // <= rearGripBias for understeer stability
  rearGripBias: number;

  // High-speed aerodynamic & stability forces
  downforceCoeff: number; // N per (m/s)^2
  yawDamping: number;
  lateralDamping: number;

  // Assists (ESC stability control)
  escEnabled: boolean;
  escStrength: number;
  escSlipThresholdDeg: number;
  escCounterSteer: number;

  // Intentional drift triggers
  handbrakeRearGripMult: number;
  liftOffOversteerDrop: number;
  powerOversteerDrop: number;

  // Drift smoke gating (rear tires only when truly sliding)
  smokeMinSpeedKmh: number;
  smokeMinRearSlipDeg: number;
  smokeHoldSec: number;
}

export const VEHICLE_TUNING: VehicleTuning = {
  lowSpeedLockDeg: 32,
  lowSpeedKmh: 25,
  highSpeedLockDeg: 5.5,
  highSpeedKmh: 200,
  ultraSpeedLockDeg: 4.5,

  turnInTimeSec: 0.25,
  returnTimeSec: 0.14,
  steeringSmoothHz: 12.0,

  tyreStiffnessB: 9.2,
  tyreShapeC: 1.38,
  tyrePlateauRatio: 0.90,
  loadSensitivity: 0.12,
  frontGripBias: 1.02,
  rearGripBias: 1.08,

  downforceCoeff: 0.62,
  yawDamping: 3.4,
  lateralDamping: 2.6,

  escEnabled: true,
  escStrength: 1.05,
  escSlipThresholdDeg: 12,
  escCounterSteer: 0.32,

  handbrakeRearGripMult: 0.42,
  liftOffOversteerDrop: 0.16,
  powerOversteerDrop: 0.14,

  smokeMinSpeedKmh: 35,
  smokeMinRearSlipDeg: 14,
  smokeHoldSec: 0.25,
};

export type TuningPresetName = 'comfort' | 'sport' | 'grip';

export const TUNING_PRESETS: Readonly<Record<TuningPresetName, Partial<VehicleTuning>>> = {
  comfort: {
    highSpeedLockDeg: 1.3,
    frontGripBias: 0.92,
    rearGripBias: 1.15,
    downforceCoeff: 0.56,
    yawDamping: 6.0,
    escStrength: 1.35,
  },
  sport: {
    highSpeedLockDeg: 1.5,
    frontGripBias: 0.94,
    rearGripBias: 1.12,
    downforceCoeff: 0.52,
    yawDamping: 5.4,
    escStrength: 1.15,
  },
  grip: {
    highSpeedLockDeg: 1.9,
    frontGripBias: 1.04,
    rearGripBias: 1.18,
    downforceCoeff: 0.72,
    yawDamping: 6.2,
    escStrength: 1.25,
  },
};

export function applyTuningPreset(name: TuningPresetName): void {
  Object.assign(VEHICLE_TUNING, TUNING_PRESETS[name]);
}

/**
 * Computes max front-wheel steering angle in radians for a given vehicle speed (m/s).
 * Piecewise curve: 32 deg (0-25 km/h), 18 deg (50), 9 deg (100), 5 deg (150), 3.5 deg (200+).
 * Scaled cleanly ONCE here (never double-scaled).
 */
export function computeSpeedSensitiveLockRad(speedMs: number, t: VehicleTuning = VEHICLE_TUNING): number {
  const kmh = Math.abs(speedMs) * 3.6;
  const lowDeg = t.lowSpeedLockDeg;
  const highDeg = t.highSpeedLockDeg;
  let deg: number;
  if (kmh <= t.lowSpeedKmh) {
    deg = lowDeg;
  } else if (kmh <= 50) {
    const u = (kmh - t.lowSpeedKmh) / Math.max(1, 50 - t.lowSpeedKmh);
    deg = lowDeg + (18.5 - lowDeg) * u;
  } else if (kmh <= 100) {
    const u = (kmh - 50) / 50;
    deg = 18.5 + (9.0 - 18.5) * u;
  } else if (kmh <= 150) {
    const u = (kmh - 100) / 50;
    deg = 9.0 + (7.0 - 9.0) * u;
  } else if (kmh <= t.highSpeedKmh) {
    const u = (kmh - 150) / Math.max(1, t.highSpeedKmh - 150);
    deg = 7.0 + (highDeg - 7.0) * u;
  } else {
    const u = Math.min(1, (kmh - t.highSpeedKmh) / 80);
    deg = highDeg + (t.ultraSpeedLockDeg - highDeg) * u;
  }
  return (deg * Math.PI) / 180;
}

/**
 * Saturating Pacejka-lite lateral tyre factor:
 * peaks smoothly around ~6-8 deg slip angle, then plateaus at ~85-90% of peak (no cliff).
 */
export function evaluateTyreCurve(alphaRad: number, t: VehicleTuning = VEHICLE_TUNING): number {
  const x = t.tyreStiffnessB * alphaRad;
  const raw = Math.sin(t.tyreShapeC * Math.atan(x));
  const absRaw = Math.abs(raw);
  const absAlpha = Math.abs(alphaRad);
  const peakRad = (7.5 * Math.PI) / 180;
  if (absAlpha <= peakRad) {
    return raw;
  }
  // Smooth blend from peak into gentle plateau at tyrePlateauRatio
  const past = Math.min(1, (absAlpha - peakRad) / ((18 * Math.PI) / 180));
  const targetMag = t.tyrePlateauRatio + (1 - t.tyrePlateauRatio) * (1 - past);
  const mag = absRaw > targetMag ? targetMag : Math.max(absRaw, t.tyrePlateauRatio * 0.96);
  return Math.sign(alphaRad) * mag;
}
