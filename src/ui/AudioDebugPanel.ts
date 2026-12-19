import {
  AUDIO_LAYER_IDS,
  AUDIO_LAYER_LABELS,
  type AudioLayerId,
  type VehicleAudio,
} from '../vehicle/VehicleAudio';

/**
 * F8 Audio Debug Panel:
 * - AudioContext state, mute status, master/engine gains, live received rpm/throttle/speed
 * - Live level meter + frequency spectrum (AnalyserNode) with peak frequency readout
 * - UNLOCK and TEST BEEP buttons
 * - Mute (M), Solo (S), and volume slider for every VehicleAudio layer
 */
export class AudioDebugPanel {
  private readonly root: HTMLDivElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx2d: CanvasRenderingContext2D | null;
  private readonly metaEl: HTMLDivElement;
  private readonly diagEl: HTMLDivElement;
  private readonly meterFill: HTMLDivElement;
  private readonly peakEl: HTMLSpanElement;
  private readonly audio: VehicleAudio;
  private open = false;

  constructor(container: HTMLElement, audio: VehicleAudio) {
    this.audio = audio;

    this.root = document.createElement('div');
    this.root.style.cssText =
      'position:fixed;top:14px;left:14px;width:368px;max-width:92vw;max-height:88vh;overflow-y:auto;' +
      'display:none;flex-direction:column;gap:8px;padding:12px 14px;z-index:62;' +
      'background:rgba(10,14,22,0.92);border:1px solid rgba(255,255,255,0.16);border-radius:12px;' +
      'backdrop-filter:blur(10px);color:#eef2f7;font-family:Inter,system-ui,sans-serif;font-size:12px;';

    const header = document.createElement('div');
    header.style.cssText = 'display:flex;justify-content:space-between;align-items:center;';
    const title = document.createElement('span');
    title.textContent = 'AUDIO DEBUG [F8]';
    title.style.cssText = 'font-weight:800;letter-spacing:0.12em;color:#f5b454;';
    this.peakEl = document.createElement('span');
    this.peakEl.textContent = 'PEAK: -- Hz';
    this.peakEl.style.cssText = 'font-variant-numeric:tabular-nums;color:#93c5fd;font-weight:700;';
    header.append(title, this.peakEl);
    this.root.appendChild(header);

    this.metaEl = document.createElement('div');
    this.metaEl.style.cssText = 'font-size:11px;color:rgba(238,242,247,0.7);';
    this.root.appendChild(this.metaEl);

    this.diagEl = document.createElement('div');
    this.diagEl.style.cssText =
      'font-size:11px;line-height:1.45;padding:6px 8px;border-radius:8px;background:rgba(4,7,12,0.85);' +
      'border:1px solid rgba(255,255,255,0.1);font-variant-numeric:tabular-nums;';
    this.root.appendChild(this.diagEl);

    // Quick action buttons
    const btnRow = document.createElement('div');
    btnRow.style.cssText = 'display:flex;gap:6px;';
    const unlockBtn = document.createElement('button');
    unlockBtn.type = 'button';
    unlockBtn.textContent = 'UNLOCK AUDIO';
    unlockBtn.style.cssText =
      'flex:1;padding:6px 8px;border-radius:7px;border:1px solid rgba(255,255,255,0.2);background:rgba(56,189,248,0.18);color:#e0f2fe;font-size:10px;font-weight:800;cursor:pointer;';
    unlockBtn.onclick = () => this.audio.unlock();
    const beepBtn = document.createElement('button');
    beepBtn.type = 'button';
    beepBtn.textContent = 'TEST BEEP [T]';
    beepBtn.style.cssText =
      'flex:1;padding:6px 8px;border-radius:7px;border:1px solid rgba(255,255,255,0.2);background:rgba(245,180,84,0.22);color:#fef3c7;font-size:10px;font-weight:800;cursor:pointer;';
    beepBtn.onclick = () => this.audio.playTestBeep();
    btnRow.append(unlockBtn, beepBtn);
    this.root.appendChild(btnRow);

    // Live output level meter
    const meterBg = document.createElement('div');
    meterBg.style.cssText =
      'width:100%;height:8px;border-radius:4px;background:rgba(255,255,255,0.08);overflow:hidden;';
    this.meterFill = document.createElement('div');
    this.meterFill.style.cssText =
      'width:0%;height:100%;background:linear-gradient(90deg,#22c55e,#eab308,#ef4444);transition:width 0.04s linear;';
    meterBg.appendChild(this.meterFill);
    this.root.appendChild(meterBg);

    this.canvas = document.createElement('canvas');
    this.canvas.width = 338;
    this.canvas.height = 88;
    this.canvas.style.cssText =
      'width:100%;height:88px;border-radius:8px;background:rgba(4,7,12,0.9);border:1px solid rgba(255,255,255,0.1);';
    this.ctx2d = this.canvas.getContext('2d');
    this.root.appendChild(this.canvas);

    const legend = document.createElement('div');
    legend.style.cssText =
      'display:flex;justify-content:space-between;font-size:10px;color:rgba(238,242,247,0.5);margin-top:-4px;';
    legend.innerHTML = '<span>0 Hz</span><span>2 kHz</span><span>6 kHz</span><span>12 kHz+</span>';
    this.root.appendChild(legend);

    for (const id of AUDIO_LAYER_IDS) {
      this.root.appendChild(this.makeLayerRow(id));
    }

    container.appendChild(this.root);
  }

  public isOpen(): boolean {
    return this.open;
  }

  public toggle(): void {
    this.open = !this.open;
    this.root.style.display = this.open ? 'flex' : 'none';
  }

  public draw(): void {
    if (!this.open || !this.ctx2d) return;

    const p = this.audio.getActiveProfile();
    const d = this.audio.getDiagnostics();
    this.metaEl.textContent = `${p.label} · ${p.architecture}`;

    const stateColor = d.state === 'running' ? '#4ade80' : '#f87171';
    const errLine = d.lastError ? `<div style="color:#f87171;">ERR: ${d.lastError}</div>` : '';
    this.diagEl.innerHTML =
      `CTX: <b style="color:${stateColor}">${d.state.toUpperCase()}</b> · MUTED: <b>${d.muted ? 'YES' : 'NO'}</b><br>` +
      `MASTER: ${d.masterGain.toFixed(2)} · ENG: ${d.engineGain.toFixed(2)}<br>` +
      `RPM: ${(d.rpmNorm * 100).toFixed(0)}% · THR: ${(d.throttle * 100).toFixed(0)}% · SPD: ${(d.speedMs * 3.6).toFixed(0)} km/h` +
      errLine;

    const w = this.canvas.width;
    const h = this.canvas.height;
    const g = this.ctx2d;
    g.clearRect(0, 0, w, h);

    const bins = this.audio.getSpectrumData();
    if (!bins) {
      this.meterFill.style.width = '0%';
      g.fillStyle = 'rgba(255,255,255,0.45)';
      g.fillText('Click UNLOCK AUDIO or press a key...', 12, h / 2);
      return;
    }

    const sampleRate = this.audio.getSampleRate();
    const nyquist = sampleRate * 0.5;
    const len = bins.length;
    const barW = w / len;

    let maxVal = 0;
    let maxIdx = 0;
    let sum = 0;
    for (let i = 0; i < len; i++) {
      const v = bins[i];
      sum += v;
      if (v > maxVal) {
        maxVal = v;
        maxIdx = i;
      }
      const bh = (v / 255) * (h - 6);
      const hz = (i / len) * nyquist;
      g.fillStyle = hz > 2000 ? (v > 140 ? '#ef4444' : '#f59e0b') : '#38bdf8';
      g.fillRect(i * barW, h - bh, Math.max(1, barW - 0.5), bh);
    }

    const levelPct = Math.min(100, Math.round(((sum / len) / 140) * 100));
    this.meterFill.style.width = `${levelPct}%`;

    const peakHz = Math.round((maxIdx / len) * nyquist);
    this.peakEl.textContent = maxVal > 8 ? `PEAK: ${peakHz} Hz` : 'PEAK: -- Hz';
    this.peakEl.style.color = maxVal > 140 && peakHz > 2000 ? '#f87171' : '#93c5fd';
  }

  private makeLayerRow(id: AudioLayerId): HTMLDivElement {
    const st = this.audio.getLayerState(id);
    const row = document.createElement('div');
    row.style.cssText =
      'display:grid;grid-template-columns:1fr 24px 24px 88px;gap:6px;align-items:center;font-size:11px;';

    const lbl = document.createElement('span');
    lbl.textContent = AUDIO_LAYER_LABELS[id];
    lbl.style.cssText = 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';

    const muteBtn = document.createElement('button');
    muteBtn.type = 'button';
    muteBtn.textContent = 'M';
    const syncMute = () => {
      muteBtn.style.cssText =
        'padding:2px 0;border-radius:4px;border:1px solid rgba(255,255,255,0.2);font-size:10px;font-weight:800;cursor:pointer;' +
        (st.muted ? 'background:#ef4444;color:#fff;' : 'background:rgba(255,255,255,0.08);color:#cbd5e1;');
    };
    syncMute();
    muteBtn.onclick = () => {
      this.audio.setLayerMuted(id, !st.muted);
      syncMute();
    };

    const soloBtn = document.createElement('button');
    soloBtn.type = 'button';
    soloBtn.textContent = 'S';
    const syncSolo = () => {
      soloBtn.style.cssText =
        'padding:2px 0;border-radius:4px;border:1px solid rgba(255,255,255,0.2);font-size:10px;font-weight:800;cursor:pointer;' +
        (st.solo ? 'background:#f5b454;color:#111;' : 'background:rgba(255,255,255,0.08);color:#cbd5e1;');
    };
    syncSolo();
    soloBtn.onclick = () => {
      this.audio.setLayerSolo(id, !st.solo);
      syncSolo();
    };

    const slider = document.createElement('input');
    slider.type = 'range';
    slider.min = '0';
    slider.max = '150';
    slider.step = '5';
    slider.value = String(Math.round(st.volume * 100));
    slider.style.cssText = 'width:100%;accent-color:#f5b454;';
    slider.oninput = () => {
      this.audio.setLayerVolume(id, Number(slider.value) / 100);
    };

    row.append(lbl, muteBtn, soloBtn, slider);
    return row;
  }

  public dispose(): void {
    this.root.remove();
  }
}
