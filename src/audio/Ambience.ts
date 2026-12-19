/**
 * Coastal Ambience Audio (independent of VehicleAudio.ts so the engine stays untouched):
 * - Stereo-panned ocean surf with a 7.8 s swell cycle (rising crash + longer retreating hiss)
 * - Distance-to-shoreline attenuation (loud near beach, fading beyond ~300 m) & tunnel muffling
 * - Rare, quiet, randomized coastal seagull calls (spatialized softly toward the sea)
 * - Respects master mute and ambience volume slider
 */
export class Ambience {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private surfFilter: BiquadFilterNode | null = null;
  private surfGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private volume = 0.65;
  private muted = false;
  private initialized = false;
  private nextGullTime = 8.0;
  private readonly unlockBound: () => void;

  constructor() {
    this.unlockBound = this.unlock.bind(this);
    window.addEventListener('keydown', this.unlockBound, { passive: true });
    window.addEventListener('pointerdown', this.unlockBound, { passive: true });
    window.addEventListener('touchend', this.unlockBound, { passive: true });
  }

  public unlock(): void {
    if (!this.initialized) {
      this.initGraph();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyMaster();
  }

  public setVolume(vol: number): void {
    this.volume = Number.isFinite(vol) ? Math.max(0, Math.min(1, vol)) : 0.65;
    this.applyMaster();
  }

  /**
   * Zero-allocation per-frame update.
   * @param elapsedSeconds Continuous clock in seconds
   * @param coastStrength 0..1 (1 on coastal stages 5-6, 0.25 near stage 1 lake, 0 inland)
   * @param distToShoreMeters Approximate distance to shoreline (fades beyond ~300 m)
   * @param inTunnel Gently muffles surf when inside a tunnel
   */
  public update(
    elapsedSeconds: number,
    coastStrength: number,
    distToShoreMeters: number,
    inTunnel: boolean
  ): void {
    if (!this.initialized || !this.ctx || this.ctx.state !== 'running') return;
    if (!this.surfFilter || !this.surfGain || !this.masterGain) return;

    const now = this.ctx.currentTime;
    const distFade = Math.max(0, 1 - Math.max(0, distToShoreMeters) / 300);
    const tunnelMul = inTunnel ? 0.28 : 1.0;
    const level = Math.max(0, Math.min(1, coastStrength)) * distFade * tunnelMul;

    // Asymmetric 7.8 s swell cycle: quicker rising crash, longer retreating hiss
    const phase = (elapsedSeconds % 7.8) / 7.8;
    const swell =
      phase < 0.28
        ? Math.sin((phase / 0.28) * (Math.PI * 0.5))
        : Math.pow(1 - (phase - 0.28) / 0.72, 1.45);

    const surfVol = level * (0.045 + swell * 0.14);
    const cutoff = inTunnel ? 220 : 260 + swell * 740;
    this.surfGain.gain.setTargetAtTime(surfVol, now, 0.08);
    this.surfFilter.frequency.setTargetAtTime(cutoff, now, 0.12);

    // Rare, quiet seagull calls only near open coast
    if (!this.muted && !inTunnel && level > 0.35 && elapsedSeconds >= this.nextGullTime) {
      this.nextGullTime = elapsedSeconds + 10 + Math.random() * 14;
      this.playSeagullCall(level * this.volume);
    }
  }

  private playSeagullCall(scale: number): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 6.5;
    bp.frequency.setValueAtTime(1450 + Math.random() * 250, now);
    bp.frequency.exponentialRampToValueAtTime(980 + Math.random() * 180, now + 0.42);

    const g = this.ctx.createGain();
    const peak = Math.min(0.032, 0.025 * scale);
    g.gain.setValueAtTime(0.0005, now);
    g.gain.linearRampToValueAtTime(peak, now + 0.07);
    g.gain.exponentialRampToValueAtTime(0.0005, now + 0.46);

    const pan = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
    if (pan) pan.pan.value = -0.35 - Math.random() * 0.55;

    src.connect(bp);
    bp.connect(g);
    if (pan) {
      g.connect(pan);
      pan.connect(this.masterGain);
    } else {
      g.connect(this.masterGain);
    }
    src.start(now, Math.random() * 1.0, 0.48);
  }

  private applyMaster(): void {
    if (!this.ctx || !this.masterGain) return;
    const target = this.muted ? 0 : this.volume * 0.75;
    this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.06);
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

    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : this.volume * 0.75;
    master.connect(ctx.destination);
    this.masterGain = master;

    // 2.5-second soft pink-ish surf noise buffer
    const len = Math.floor(ctx.sampleRate * 2.5);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      last = (last + 0.04 * w) / 1.04;
      data[i] = w * 0.35 + last * 1.6;
    }
    this.noiseBuffer = buf;

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 400;
    filter.Q.value = 0.65;

    const gain = ctx.createGain();
    gain.gain.value = 0;

    src.connect(filter);
    filter.connect(gain);

    if (ctx.createStereoPanner) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = -0.62; // sea sits on the left side of the coastal highway
      gain.connect(panner);
      panner.connect(master);
    } else {
      gain.connect(master);
    }

    src.start();
    this.surfFilter = filter;
    this.surfGain = gain;
    this.initialized = true;
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.unlockBound);
    window.removeEventListener('pointerdown', this.unlockBound);
    window.removeEventListener('touchend', this.unlockBound);
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.noiseBuffer = null;
    this.initialized = false;
  }
}
