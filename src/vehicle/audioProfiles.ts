import type { CarId } from './VehicleModel';

/**
 * Parameter-only per-car sound profiles for the restored SALTLINE engine synth.
 * All cars share the exact same original warm sawtooth + triangle-sub + soft-clip
 * + lowpass architecture — differentiated purely by these tuning parameters.
 */
export interface CarAudioProfile {
  id: CarId;
  label: string;
  architecture: string;
  idleRpm: number;
  redlineRpm: number;
  /** Fundamental pitch mapping (Hz) */
  baseHz: number;
  rangeHz: number;
  /** Relative level of the half-frequency triangle sub oscillator (harmonic mix) */
  subMix: number;
  /** Main oscillator level multiplier */
  mainMix: number;
  /** Exhaust lowpass filter sweep (Hz) and gentle resonance */
  filterBase: number;
  filterRange: number;
  filterQ: number;
  /** Filtered intake/exhaust air noise mixed subtly with throttle */
  noiseAmount: number;
  /** Turbo cars get a very subtle non-tonal filtered-noise spool (no sine whistle) */
  hasTurbo: boolean;
  /** Overall engine gain trim */
  gain: number;
  /** Exhaust shift/lift pop intensity scale */
  popScale: number;
}

export const CAR_AUDIO_PROFILES: Readonly<Record<CarId, CarAudioProfile>> = {
  // Smooth twin-turbo straight-six: balanced, silky, subtle non-tonal air spool
  bmw_m4: {
    id: 'bmw_m4',
    label: 'BMW M4 Competition',
    architecture: '3.0L Twin-Turbo Inline-6',
    idleRpm: 900,
    redlineRpm: 7200,
    baseHz: 48,
    rangeHz: 148,
    subMix: 0.90,
    mainMix: 1.0,
    filterBase: 220,
    filterRange: 940,
    filterQ: 1.9,
    noiseAmount: 0.035,
    hasTurbo: true,
    gain: 1.0,
    popScale: 1.0,
  },

  // Higher, crisper naturally aspirated flat-six
  porsche_911: {
    id: 'porsche_911',
    label: 'Porsche 911 GT3',
    architecture: '4.0L Naturally Aspirated Flat-6',
    idleRpm: 950,
    redlineRpm: 8400,
    baseHz: 58,
    rangeHz: 192,
    subMix: 0.65,
    mainMix: 1.08,
    filterBase: 280,
    filterRange: 1240,
    filterQ: 2.0,
    noiseAmount: 0.06,
    hasTurbo: false,
    gain: 1.06,
    popScale: 0.9,
  },

  // Higher-pitched exotic naturally aspirated V10
  audi_r8: {
    id: 'audi_r8',
    label: 'Audi R8 V10 Performance',
    architecture: '5.2L Naturally Aspirated V10',
    idleRpm: 900,
    redlineRpm: 8500,
    baseHz: 66,
    rangeHz: 215,
    subMix: 0.52,
    mainMix: 1.12,
    filterBase: 320,
    filterRange: 1380,
    filterQ: 2.0,
    noiseAmount: 0.075,
    hasTurbo: false,
    gain: 1.08,
    popScale: 1.15,
  },

  // Deep, bass-heavy cross-plane V8
  amg_gt: {
    id: 'amg_gt',
    label: 'Mercedes-AMG GT',
    architecture: '4.0L Twin-Turbo V8',
    idleRpm: 880,
    redlineRpm: 7200,
    baseHz: 39,
    rangeHz: 132,
    subMix: 1.38,
    mainMix: 0.96,
    filterBase: 190,
    filterRange: 840,
    filterQ: 2.1,
    noiseAmount: 0.045,
    hasTurbo: true,
    gain: 1.10,
    popScale: 1.35,
  },
};

export function getCarAudioProfile(id: CarId): CarAudioProfile {
  return CAR_AUDIO_PROFILES[id] ?? CAR_AUDIO_PROFILES.bmw_m4;
}
