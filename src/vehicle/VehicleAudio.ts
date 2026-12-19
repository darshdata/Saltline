import type { CarSoundProfile } from './carConfigs';
import { type CarAudioProfile, CAR_AUDIO_PROFILES } from './audioProfiles';

export interface VehicleAudioParams {
  rpmNormalized: number; // [0, 1]
  throttle: number; // [0, 1]
  brake?: number; // [0, 1]
  speedMetersPerSec: number;
  driftIntensity: number; // [0, 1]
  surfaceRumble?: number; // [0, 1]
  inTunnel?: boolean;
  justShifted?: boolean;
  throttleLiftPop?: boolean;
  onLimiter?: boolean;
  downshiftBlip?: boolean;
}

export type AudioLayerId =
  | 'engineMain'
  | 'engineExhaust'
  | 'intake'
  | 'turbo'
  | 'wind'
  | 'tyres'
  | 'road'
  | 'shifts'
  | 'collisions'
  | 'ambience';

export const AUDIO_LAYER_IDS: readonly AudioLayerId[] = [
  'engineMain',
  'engineExhaust',
  'intake',
  'turbo',
  'wind',
  'tyres',
  'road',
  'shifts',
  'collisions',
  'ambience',
];

export const AUDIO_LAYER_LABELS: Readonly<Record<AudioLayerId, string>> = {
  engineMain: 'Engine (Saw)',
  engineExhaust: 'Engine Sub (Tri)',
  intake: 'Exhaust Air Noise',
  turbo: 'Turbo Spool (Noise)',
  wind: 'Wind Rush',
  tyres: 'Tire Screech',
  road: 'Road / Gravel Rumble',
  shifts: 'Exhaust Pops / Shifts',
  collisions: 'Collision Thud',
  ambience: 'Ocean Surf',
};

export interface LayerMixerState {
  volume: number; // 0..1.5
  muted: boolean;
  solo: boolean;
}

export interface BusVolumes {
  master: number; // 0..1
  engine: number; // 0..1
  effects: number; // 0..1
  ambience: number; // 0..1
}

export interface AudioDiagnostics {
  state: string;
  muted: boolean;
  masterGain: number;
  engineGain: number;
  rpmNorm: number;
  throttle: number;
  speedMs: number;
  drift: number;
  lastError: string;
}

/**
 * Restored original SALTLINE Web Audio engine:
 * - Warm sawtooth + half-frequency triangle sub -> original soft-clip WaveShaper -> lowpass filter.
 * - Removed the pure sine-wave turbo oscillator whistle (1600-4000 Hz) entirely.
 * - Turbo cars use only a very quiet, non-tonal filtered-noise air spool.
 * - Original wind, ocean surf, tire screech, road rumble, tunnel echo, exhaust pops, and thuds.
 * - Per-car character comes strictly from parameter changes in audioProfiles.ts.
 */
export class VehicleAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineBus: GainNode | null = null;
  private effectsBus: GainNode | null = null;
  private ambienceBus: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private spectrumBuf: Uint8Array<ArrayBuffer> | null = null;

  // Original engine synth nodes
  private engineOscMain: OscillatorNode | null = null;
  private engineOscSub: OscillatorNode | null = null;
  private engineMainTrim: GainNode | null = null;
  private engineSubTrim: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  // Subtle filtered noise air layer (per-car noiseAmount)
  private intakeFilter: BiquadFilterNode | null = null;
  private intakeGain: GainNode | null = null;

  // Non-tonal filtered-noise turbo spool (replaces pure sine whistle)
  private turboFilter: BiquadFilterNode | null = null;
  private turboGain: GainNode | null = null;

  // Original supporting layers
  private screechGain: GainNode | null = null;
  private screechFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private oceanGain: GainNode | null = null;
  private rumbleGain: GainNode | null = null;
  private tunnelWetGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private profile: CarAudioProfile = CAR_AUDIO_PROFILES.bmw_m4;
  private muted = false;
  private initialized = false;
  private loggedUpdateError = false;
  private loggedNanWarning = false;
  private lastError = '';
  private lastDiagRpm = 0;
  private lastDiagThrottle = 0;
  private lastDiagSpeed = 0;
  private lastDiagDrift = 0;
  private lastDiagMasterGain = 0;
  private lastDiagEngineGain = 0;

  private busVolumes: BusVolumes = {
    master: 0.8,
    engine: 0.9,
    effects: 0.85,
    ambience: 0.8,
  };

  private readonly layerState: Record<AudioLayerId, LayerMixerState> = {
    engineMain: { volume: 1.0, muted: false, solo: false },
    engineExhaust: { volume: 1.0, muted: false, solo: false },
    intake: { volume: 1.0, muted: false, solo: false },
    turbo: { volume: 1.0, muted: false, solo: false },
    wind: { volume: 1.0, muted: false, solo: false },
    tyres: { volume: 1.0, muted: false, solo: false },
    road: { volume: 1.0, muted: false, solo: false },
    shifts: { volume: 1.0, muted: false, solo: false },
    collisions: { volume: 1.0, muted: false, solo: false },
    ambience: { volume: 1.0, muted: false, solo: false },
  };

  private readonly unlockBound: () => void;
  private readonly visibilityBound: () => void;

  constructor() {
    this.unlockBound = this.unlock.bind(this);
    this.visibilityBound = () => {
      if (document.visibilityState === 'visible') this.unlock();
    };
    window.addEventListener('keydown', this.unlockBound, { passive: true });
    window.addEventListener('pointerdown', this.unlockBound, { passive: true });
    window.addEventListener('touchend', this.unlockBound, { passive: true });
    window.addEventListener('focus', this.unlockBound, { passive: true });
    document.addEventListener('visibilitychange', this.visibilityBound);
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyBusVolumes();
  }

  public toggleMuted(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public setBusVolumes(vols: Partial<BusVolumes>): void {
    if (vols.master !== undefined) this.busVolumes.master = this.safeRange(vols.master, 0, 1, 0.8, 'master');
    if (vols.engine !== undefined) this.busVolumes.engine = this.safeRange(vols.engine, 0, 1, 0.9, 'engine');
    if (vols.effects !== undefined) this.busVolumes.effects = this.safeRange(vols.effects, 0, 1, 0.85, 'effects');
    if (vols.ambience !== undefined) this.busVolumes.ambience = this.safeRange(vols.ambience, 0, 1, 0.8, 'ambience');
    this.applyBusVolumes();
  }

  public getDiagnostics(): AudioDiagnostics {
    return {
      state: this.ctx ? this.ctx.state : 'uninitialized',
      muted: this.muted,
      masterGain: this.lastDiagMasterGain,
      engineGain: this.lastDiagEngineGain,
      rpmNorm: this.lastDiagRpm,
      throttle: this.lastDiagThrottle,
      speedMs: this.lastDiagSpeed,
      drift: this.lastDiagDrift,
      lastError: this.lastError,
    };
  }

  /**
   * Plays a short 440 Hz test tone directly to destination so the user can confirm output works.
   */
  public playTestBeep(): void {
    this.unlock();
    if (!this.ctx) {
      this.lastError = 'No AudioContext available';
      return;
    }
    try {
      const ctx = this.ctx;
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(440, now);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.18, now + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.3);
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
    }
  }

  public getLayerState(id: AudioLayerId): LayerMixerState {
    return this.layerState[id];
  }

  public setLayerVolume(id: AudioLayerId, volume: number): void {
    this.layerState[id].volume = Math.max(0, Math.min(1.5, volume));
  }

  public setLayerMuted(id: AudioLayerId, muted: boolean): void {
    this.layerState[id].muted = muted;
  }

  public setLayerSolo(id: AudioLayerId, solo: boolean): void {
    this.layerState[id].solo = solo;
  }

  public getActiveProfile(): CarAudioProfile {
    return this.profile;
  }

  public isUsingSamples(): boolean {
    return false;
  }

  public getSpectrumData(): Uint8Array<ArrayBuffer> | null {
    if (!this.analyser || !this.spectrumBuf) return null;
    this.analyser.getByteFrequencyData(this.spectrumBuf);
    return this.spectrumBuf;
  }

  public getSampleRate(): number {
    return this.ctx?.sampleRate ?? 48000;
  }

  public unlock(): void {
    if (!this.initialized) {
      this.initGraph();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {
        // Ignore resume rejection if browser policy delays unlock
      });
    }
  }

  /** Legacy hook kept for compatibility with callers passing CarSoundProfile. */
  public applySoundProfile(_legacy: CarSoundProfile): void {
    // Active profile is set by setCarAudioProfile().
  }

  public setCarAudioProfile(profile: CarAudioProfile): void {
    this.profile = profile;
    if (this.ctx && this.engineFilter) {
      this.engineFilter.Q.setTargetAtTime(profile.filterQ, this.ctx.currentTime, 0.04);
    }
  }

  public update(params: VehicleAudioParams): void {
    try {
      this.updateInner(params);
    } catch (err) {
      if (!this.loggedUpdateError) {
        this.loggedUpdateError = true;
        this.lastError = err instanceof Error ? err.message : String(err);
        console.error('[VehicleAudio] update() error (silenced to protect game loop):', err);
      }
    }
  }

  private safeRange(value: number, min: number, max: number, fallback: number, label: string): number {
    if (!Number.isFinite(value)) {
      if (!this.loggedNanWarning) {
        this.loggedNanWarning = true;
        this.lastError = `Non-finite audio value: ${label}=${String(value)}`;
        console.warn(`[VehicleAudio] Clamped non-finite ${label}:`, value);
      }
      return fallback;
    }
    return value < min ? min : value > max ? max : value;
  }

  private updateInner(params: VehicleAudioParams): void {
    const rpmNorm = this.safeRange(params.rpmNormalized, 0, 1, 0, 'rpmNormalized');
    const throttle = this.safeRange(params.throttle, 0, 1, 0, 'throttle');
    const absSpeed = Math.abs(this.safeRange(params.speedMetersPerSec, -150, 150, 0, 'speed'));
    const speedRatio = Math.min(1, absSpeed / 62);
    const drift = this.safeRange(params.driftIntensity, 0, 1, 0, 'driftIntensity');
    const rumble = this.safeRange(params.surfaceRumble ?? 0, 0, 1, 0, 'surfaceRumble');

    this.lastDiagRpm = rpmNorm;
    this.lastDiagThrottle = throttle;
    this.lastDiagSpeed = absSpeed;
    this.lastDiagDrift = drift;

    if (!this.initialized || !this.ctx) return;
    if (this.ctx.state === 'suspended') {
      this.lastDiagMasterGain = 0;
      this.lastDiagEngineGain = 0;
      return;
    }
    if (this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;
    const p = this.profile;

    const mainMul = this.effectiveLayerGain('engineMain');
    const subMul = this.effectiveLayerGain('engineExhaust');
    const intakeMul = this.effectiveLayerGain('intake');
    const turboMul = this.effectiveLayerGain('turbo');
    const windMul = this.effectiveLayerGain('wind');
    const tyreMul = this.effectiveLayerGain('tyres');
    const roadMul = this.effectiveLayerGain('road');
    const ambMul = this.effectiveLayerGain('ambience');

    this.lastDiagMasterGain = this.muted ? 0 : this.busVolumes.master * 0.52;

    // 1. Original engine rumble & rev frequency (per-car parameter tuning)
    if (
      this.engineOscMain &&
      this.engineOscSub &&
      this.engineMainTrim &&
      this.engineSubTrim &&
      this.engineFilter &&
      this.engineGain
    ) {
      const baseHz = this.safeRange(p.baseHz + rpmNorm * p.rangeHz, 20, 1200, 60, 'baseHz');
      this.engineOscMain.frequency.setTargetAtTime(baseHz, now, 0.035);
      this.engineOscSub.frequency.setTargetAtTime(baseHz * 0.5, now, 0.035);

      this.engineMainTrim.gain.setTargetAtTime(p.mainMix * mainMul, now, 0.03);
      this.engineSubTrim.gain.setTargetAtTime(p.subMix * subMul, now, 0.03);

      const cutoff = this.safeRange(
        Math.min(4800, p.filterBase + rpmNorm * p.filterRange + throttle * 460),
        80,
        8500,
        400,
        'engineCutoff'
      );
      this.engineFilter.frequency.setTargetAtTime(cutoff, now, 0.04);

      const engVol = (0.14 + throttle * 0.11 + rpmNorm * 0.08) * p.gain;
      const stutter = params.onLimiter && Math.sin(now * 95) > 0 ? 0.15 : 1.0;
      const finalEng = this.safeRange(engVol * stutter, 0, 1, 0.14, 'engVol');
      this.engineGain.gain.setTargetAtTime(finalEng, now, 0.025);
      this.lastDiagEngineGain = finalEng * this.busVolumes.engine;
    }

    // 1b. Subtle throttle-driven exhaust air noise (adds texture per car)
    if (this.intakeFilter && this.intakeGain) {
      const airCut = 340 + rpmNorm * 900;
      this.intakeFilter.frequency.setTargetAtTime(airCut, now, 0.05);
      this.intakeGain.gain.setTargetAtTime(
        (0.2 + throttle * 0.8) * (0.35 + rpmNorm * 0.65) * p.noiseAmount * intakeMul,
        now,
        0.04
      );
    }

    // 1c. Turbo air spool (non-tonal filtered noise ONLY — sine whistle removed)
    if (this.turboFilter && this.turboGain) {
      if (p.hasTurbo) {
        const boost = Math.max(0, rpmNorm - 0.35) * throttle;
        this.turboFilter.frequency.setTargetAtTime(1750 + rpmNorm * 1450, now, 0.06);
        this.turboGain.gain.setTargetAtTime(boost * 0.022 * turboMul, now, 0.06);
      } else {
        this.turboGain.gain.setTargetAtTime(0, now, 0.06);
      }
    }

    // 2. Tire drift screech (original level, softened Q so it never whistles)
    if (this.screechGain && this.screechFilter) {
      const screechAmount = drift > 0.16 ? Math.pow((drift - 0.16) / 0.84, 1.35) : 0;
      this.screechGain.gain.setTargetAtTime(screechAmount * 0.18 * tyreMul, now, 0.04);
      this.screechFilter.frequency.setTargetAtTime(980 + screechAmount * 520, now, 0.05);
    }

    // 2b. Gravel / grass surface rumble (original level)
    if (this.rumbleGain) {
      this.rumbleGain.gain.setTargetAtTime(rumble * 0.14 * roadMul, now, 0.05);
    }

    // 2c. Tunnel echo reverb wet mix (original level, damped feedback)
    if (this.tunnelWetGain) {
      this.tunnelWetGain.gain.setTargetAtTime(params.inTunnel ? 0.32 : 0.0, now, 0.14);
    }

    // 2d. Exhaust gear-shift pop, downshift blip & throttle lift pop
    if (params.justShifted) {
      this.playExhaustPop(0.55 * p.popScale);
    } else if (params.downshiftBlip) {
      this.playExhaustPop(0.45 * p.popScale);
    } else if (params.throttleLiftPop) {
      this.playExhaustPop(0.35 * p.popScale);
    }

    // 3. Coastal wind rush + distant ocean surf floor (original levels)
    if (this.windGain && this.windFilter && this.oceanGain) {
      const windLevel = Math.pow(speedRatio, 1.35) * 0.22 * windMul;
      this.windGain.gain.setTargetAtTime(windLevel, now, 0.08);
      this.windFilter.frequency.setTargetAtTime(260 + speedRatio * 1150, now, 0.08);

      const surfLevel = 0.045 * (1 - speedRatio * 0.55) * ambMul;
      this.oceanGain.gain.setTargetAtTime(surfLevel, now, 0.2);
    }
  }

  public playExhaustPop(intensity = 0.5): void {
    const shiftMul = this.effectiveLayerGain('shifts');
    if (
      this.muted ||
      shiftMul <= 0.001 ||
      !this.initialized ||
      !this.ctx ||
      !this.effectsBus ||
      !this.noiseBuffer ||
      this.ctx.state !== 'running'
    ) {
      return;
    }
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 380 + intensity * 260;
    bp.Q.value = 1.4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.16 * intensity * shiftMul, now + 0.005);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.effectsBus);
    src.start(now);
    src.stop(now + 0.08);
  }

  /**
   * Plays a short muted thud + lowpass noise scuff (~90ms) on soft NPC shoulder bumps.
   */
  public playSoftThud(intensity = 0.6): void {
    const colMul = this.effectiveLayerGain('collisions');
    if (
      this.muted ||
      colMul <= 0.001 ||
      !this.initialized ||
      !this.ctx ||
      !this.effectsBus ||
      this.ctx.state !== 'running'
    ) {
      return;
    }
    const now = this.ctx.currentTime;
    const amp = Math.max(0.08, Math.min(0.42, intensity * 0.35)) * colMul;

    const thumpOsc = this.ctx.createOscillator();
    const thumpGain = this.ctx.createGain();
    thumpOsc.type = 'sine';
    thumpOsc.frequency.setValueAtTime(115, now);
    thumpOsc.frequency.exponentialRampToValueAtTime(42, now + 0.085);

    thumpGain.gain.setValueAtTime(0.001, now);
    thumpGain.gain.linearRampToValueAtTime(amp, now + 0.008);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

    thumpOsc.connect(thumpGain);
    thumpGain.connect(this.effectsBus);
    thumpOsc.start(now);
    thumpOsc.stop(now + 0.095);

    if (this.noiseBuffer) {
      const scuffSrc = this.ctx.createBufferSource();
      scuffSrc.buffer = this.noiseBuffer;
      const scuffFilter = this.ctx.createBiquadFilter();
      scuffFilter.type = 'lowpass';
      scuffFilter.frequency.value = 340;
      const scuffGain = this.ctx.createGain();
      scuffGain.gain.setValueAtTime(0.001, now);
      scuffGain.gain.linearRampToValueAtTime(amp * 0.55, now + 0.006);
      scuffGain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);

      scuffSrc.connect(scuffFilter);
      scuffFilter.connect(scuffGain);
      scuffGain.connect(this.effectsBus);
      scuffSrc.start(now);
      scuffSrc.stop(now + 0.08);
    }
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.unlockBound);
    window.removeEventListener('pointerdown', this.unlockBound);
    window.removeEventListener('touchend', this.unlockBound);
    window.removeEventListener('focus', this.unlockBound);
    document.removeEventListener('visibilitychange', this.visibilityBound);

    if (this.engineOscMain) {
      try {
        this.engineOscMain.stop();
        this.engineOscSub?.stop();
      } catch {
        // Ignore already-stopped nodes
      }
    }

    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.noiseBuffer = null;
    this.spectrumBuf = null;
    this.initialized = false;
  }

  private effectiveLayerGain(id: AudioLayerId): number {
    const anySolo = AUDIO_LAYER_IDS.some((k) => this.layerState[k].solo);
    const st = this.layerState[id];
    if (anySolo && !st.solo) return 0;
    if (st.muted) return 0;
    return st.volume;
  }

  private applyBusVolumes(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const m = this.muted ? 0 : this.busVolumes.master * 0.52;
    this.masterGain?.gain.setTargetAtTime(m, now, 0.04);
    this.engineBus?.gain.setTargetAtTime(this.busVolumes.engine, now, 0.04);
    this.effectsBus?.gain.setTargetAtTime(this.busVolumes.effects, now, 0.04);
    this.ambienceBus?.gain.setTargetAtTime(this.busVolumes.ambience, now, 0.04);
  }

  private initGraph(): void {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    let ctx: AudioContext;
    try {
      ctx = new AudioCtx();
    } catch {
      return;
    }
    this.ctx = ctx;

    // Master chain: master -> gentle compressor -> 9 kHz ceiling -> analyser -> destination
    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : this.busVolumes.master * 0.52;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -10;
    compressor.knee.value = 14;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.01;
    compressor.release.value = 0.15;

    const ceiling = ctx.createBiquadFilter();
    ceiling.type = 'lowpass';
    ceiling.frequency.value = 9000;
    ceiling.Q.value = 0.65;

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.8;
    this.spectrumBuf = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));

    master.connect(compressor);
    compressor.connect(ceiling);
    ceiling.connect(analyser);
    analyser.connect(ctx.destination);

    this.masterGain = master;
    this.analyser = analyser;

    // Category buses
    const engineBus = ctx.createGain();
    engineBus.gain.value = this.busVolumes.engine;
    engineBus.connect(master);
    this.engineBus = engineBus;

    const effectsBus = ctx.createGain();
    effectsBus.gain.value = this.busVolumes.effects;
    effectsBus.connect(master);
    this.effectsBus = effectsBus;

    const ambienceBus = ctx.createGain();
    ambienceBus.gain.value = this.busVolumes.ambience;
    ambienceBus.connect(master);
    this.ambienceBus = ambienceBus;

    // Shared 2-second noise buffer for wind, surf, tire screech, and rumble (original formula)
    const noiseLen = ctx.sampleRate * 2;
    const noiseBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    const noiseData = noiseBuf.getChannelData(0);
    this.noiseBuffer = noiseBuf;
    let lastOut = 0;
    for (let i = 0; i < noiseLen; i++) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.05 * white) / 1.05;
      noiseData[i] = white * 0.55 + lastOut * 1.4;
    }

    // === 1. Original Engine Synth (sawtooth + triangle sub -> soft-clip -> lowpass) ===
    const oscMain = ctx.createOscillator();
    oscMain.type = 'sawtooth';
    oscMain.frequency.value = this.profile.baseHz;

    const oscSub = ctx.createOscillator();
    oscSub.type = 'triangle';
    oscSub.frequency.value = this.profile.baseHz * 0.5;

    const mainTrim = ctx.createGain();
    mainTrim.gain.value = this.profile.mainMix;

    const subTrim = ctx.createGain();
    subTrim.gain.value = this.profile.subMix;

    const shaper = ctx.createWaveShaper();
    shaper.curve = createSoftClipCurve(256);

    const engFilter = ctx.createBiquadFilter();
    engFilter.type = 'lowpass';
    engFilter.frequency.value = this.profile.filterBase;
    engFilter.Q.value = this.profile.filterQ;

    const engGain = ctx.createGain();
    engGain.gain.value = 0.14;

    oscMain.connect(mainTrim);
    oscSub.connect(subTrim);
    mainTrim.connect(shaper);
    subTrim.connect(shaper);
    shaper.connect(engFilter);
    engFilter.connect(engGain);
    engGain.connect(engineBus);

    oscMain.start();
    oscSub.start();

    this.engineOscMain = oscMain;
    this.engineOscSub = oscSub;
    this.engineMainTrim = mainTrim;
    this.engineSubTrim = subTrim;
    this.engineFilter = engFilter;
    this.engineGain = engGain;

    // === 1b. Subtle Exhaust Air Noise ===
    const intakeSrc = ctx.createBufferSource();
    intakeSrc.buffer = noiseBuf;
    intakeSrc.loop = true;
    const intakeFilter = ctx.createBiquadFilter();
    intakeFilter.type = 'bandpass';
    intakeFilter.frequency.value = 500;
    intakeFilter.Q.value = 0.9;
    const intakeGain = ctx.createGain();
    intakeGain.gain.value = 0;
    intakeSrc.connect(intakeFilter);
    intakeFilter.connect(intakeGain);
    intakeGain.connect(engineBus);
    intakeSrc.start();
    this.intakeFilter = intakeFilter;
    this.intakeGain = intakeGain;

    // === 2. Tire Screech (original level, softened Q) ===
    const screechSrc = ctx.createBufferSource();
    screechSrc.buffer = noiseBuf;
    screechSrc.loop = true;
    const screechFilter = ctx.createBiquadFilter();
    screechFilter.type = 'bandpass';
    screechFilter.frequency.value = 1100;
    screechFilter.Q.value = 3.2;
    const screechGain = ctx.createGain();
    screechGain.gain.value = 0;
    screechSrc.connect(screechFilter);
    screechFilter.connect(screechGain);
    screechGain.connect(effectsBus);
    screechSrc.start();
    this.screechFilter = screechFilter;
    this.screechGain = screechGain;

    // === 3. Coastal Wind Rush (original) ===
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noiseBuf;
    windSrc.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'lowpass';
    windFilter.frequency.value = 320;
    windFilter.Q.value = 0.8;
    const windGain = ctx.createGain();
    windGain.gain.value = 0;
    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(ambienceBus);
    windSrc.start();
    this.windFilter = windFilter;
    this.windGain = windGain;

    // === 4. Distant Ocean Surf (original) ===
    const surfSrc = ctx.createBufferSource();
    surfSrc.buffer = noiseBuf;
    surfSrc.loop = true;
    const surfFilter = ctx.createBiquadFilter();
    surfFilter.type = 'lowpass';
    surfFilter.frequency.value = 190;
    const surfGain = ctx.createGain();
    surfGain.gain.value = 0.04;
    surfSrc.connect(surfFilter);
    surfFilter.connect(surfGain);
    surfGain.connect(ambienceBus);
    surfSrc.start();
    this.oceanGain = surfGain;

    // === 5. Turbo Spool (filtered noise ONLY — replaces original sine whistle!) ===
    const turboSrc = ctx.createBufferSource();
    turboSrc.buffer = noiseBuf;
    turboSrc.loop = true;
    const turboFilter = ctx.createBiquadFilter();
    turboFilter.type = 'bandpass';
    turboFilter.frequency.value = 1900;
    turboFilter.Q.value = 1.4;
    const turboGain = ctx.createGain();
    turboGain.gain.value = 0;
    turboSrc.connect(turboFilter);
    turboFilter.connect(turboGain);
    turboGain.connect(engineBus);
    turboSrc.start();
    this.turboFilter = turboFilter;
    this.turboGain = turboGain;

    // === 6. Surface rumble (gravel/grass, original) ===
    const rumbleSrc = ctx.createBufferSource();
    rumbleSrc.buffer = noiseBuf;
    rumbleSrc.loop = true;
    const rumbleFilter = ctx.createBiquadFilter();
    rumbleFilter.type = 'lowpass';
    rumbleFilter.frequency.value = 140;
    const rumbleGain = ctx.createGain();
    rumbleGain.gain.value = 0;
    rumbleSrc.connect(rumbleFilter);
    rumbleFilter.connect(rumbleGain);
    rumbleGain.connect(effectsBus);
    rumbleSrc.start();
    this.rumbleGain = rumbleGain;

    // === 7. Tunnel reverb delay echo (damped feedback) ===
    const delay = ctx.createDelay(0.4);
    delay.delayTime.value = 0.14;
    const damp = ctx.createBiquadFilter();
    damp.type = 'lowpass';
    damp.frequency.value = 2200;
    const fb = ctx.createGain();
    fb.gain.value = 0.38;
    const wetGain = ctx.createGain();
    wetGain.gain.value = 0;
    engGain.connect(delay);
    delay.connect(damp);
    damp.connect(fb);
    fb.connect(delay);
    damp.connect(wetGain);
    wetGain.connect(engineBus);
    this.tunnelWetGain = wetGain;

    this.initialized = true;
  }
}

function createSoftClipCurve(samples: number): Float32Array<ArrayBuffer> {
  const buf = new ArrayBuffer(samples * 4);
  const curve = new Float32Array(buf);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    curve[i] = ((3 + 12) * x * 20 * (Math.PI / 180)) / (Math.PI + 12 * Math.abs(x));
  }
  return curve;
}
