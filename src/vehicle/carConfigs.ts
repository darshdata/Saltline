import type { CarId } from './VehicleModel';

export interface CarMeshMap {
  bodyPaint?: string[];
  wheels?: string[];
  steeringWheel?: string[];
  headlights?: string[];
  brakeLights?: string[];
}

export interface CarCameraOffsets {
  chase: [number, number, number];
  bumper: [number, number, number];
  hood: [number, number, number];
  cockpit: [number, number, number];
}

export interface CarSoundProfile {
  baseHz: number;
  rangeHz: number;
  filterBase: number;
  filterRange: number;
  gain: number;
}

export interface CarHandlingConfig {
  id: CarId;
  category: string;
  massKg: number;
  powerHp: number;
  drivetrain: 'RWD' | 'AWD';
  maxSpeedMs: number; // m/s
  accelFactor: number;
  brakeFactor: number;
  grip: number;
  steeringLockRad: number;
  gearSpeedBounds: readonly number[]; // length 7
  cameraOffsets: CarCameraOffsets;
  soundProfile: CarSoundProfile;
  // Normalized 0..100 stat bars for Garage screen
  stats: {
    topSpeed: number;
    acceleration: number;
    handling: number;
    braking: number;
  };
}

export const SELECTABLE_CAR_IDS: readonly CarId[] = ['bmw_m4', 'porsche_911', 'audi_r8'];

export const CAR_HANDLING_CONFIGS: Readonly<Record<CarId, CarHandlingConfig>> = {
  bmw_m4: {
    id: 'bmw_m4',
    category: 'Compact Sports Coupe',
    massKg: 1725,
    powerHp: 503,
    drivetrain: 'RWD',
    maxSpeedMs: 64,
    accelFactor: 1.0,
    brakeFactor: 1.0,
    grip: 1.0,
    steeringLockRad: 0.42,
    gearSpeedBounds: [0, 13.5, 22.5, 32.5, 42.5, 52.5, 64.0],
    cameraOffsets: {
      chase: [0, 2.35, 6.2],
      bumper: [0, 0.68, -2.25],
      hood: [0, 1.18, -0.82],
      cockpit: [-0.36, 1.12, -0.02],
    },
    soundProfile: {
      baseHz: 48,
      rangeHz: 148,
      filterBase: 220,
      filterRange: 940,
      gain: 1.0,
    },
    stats: {
      topSpeed: 84,
      acceleration: 82,
      handling: 85,
      braking: 84,
    },
  },
  porsche_911: {
    id: 'porsche_911',
    category: 'GT Coupe',
    massKg: 1435,
    powerHp: 502,
    drivetrain: 'RWD',
    maxSpeedMs: 69,
    accelFactor: 1.1,
    brakeFactor: 1.12,
    grip: 1.14,
    steeringLockRad: 0.40,
    gearSpeedBounds: [0, 14.5, 24.5, 35.0, 46.0, 57.5, 69.0],
    cameraOffsets: {
      chase: [0, 2.25, 6.0],
      bumper: [0, 0.62, -2.18],
      hood: [0, 1.12, -0.76],
      cockpit: [-0.35, 1.08, 0.04],
    },
    soundProfile: {
      baseHz: 56,
      rangeHz: 185,
      filterBase: 260,
      filterRange: 1120,
      gain: 1.08,
    },
    stats: {
      topSpeed: 90,
      acceleration: 90,
      handling: 96,
      braking: 95,
    },
  },
  audi_r8: {
    id: 'audi_r8',
    category: 'Mid-Engine Supercar',
    massKg: 1595,
    powerHp: 602,
    drivetrain: 'AWD',
    maxSpeedMs: 74,
    accelFactor: 1.22,
    brakeFactor: 1.08,
    grip: 1.1,
    steeringLockRad: 0.39,
    gearSpeedBounds: [0, 15.5, 26.5, 38.0, 50.0, 62.0, 74.0],
    cameraOffsets: {
      chase: [0, 2.18, 6.15],
      bumper: [0, 0.58, -2.28],
      hood: [0, 1.06, -0.84],
      cockpit: [-0.36, 1.02, -0.10],
    },
    soundProfile: {
      baseHz: 62,
      rangeHz: 205,
      filterBase: 290,
      filterRange: 1220,
      gain: 1.12,
    },
    stats: {
      topSpeed: 97,
      acceleration: 96,
      handling: 92,
      braking: 91,
    },
  },
  amg_gt: {
    id: 'amg_gt',
    category: 'Grand Tourer',
    massKg: 1650,
    powerHp: 577,
    drivetrain: 'RWD',
    maxSpeedMs: 68,
    accelFactor: 1.08,
    brakeFactor: 1.04,
    grip: 1.03,
    steeringLockRad: 0.40,
    gearSpeedBounds: [0, 14.0, 23.8, 34.2, 45.0, 56.0, 68.0],
    cameraOffsets: {
      chase: [0, 2.30, 6.25],
      bumper: [0, 0.64, -2.30],
      hood: [0, 1.14, -0.96],
      cockpit: [-0.36, 1.09, 0.10],
    },
    soundProfile: {
      baseHz: 42,
      rangeHz: 140,
      filterBase: 195,
      filterRange: 880,
      gain: 1.1,
    },
    stats: {
      topSpeed: 89,
      acceleration: 88,
      handling: 87,
      braking: 88,
    },
  },
};
