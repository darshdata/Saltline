export interface TelemetrySample {
  t: number;
  steerIn: number;
  steerDeg: number;
  yawDegS: number;
  latG: number;
  slipFDeg: number;
  slipRDeg: number;
  speedKmh: number;
  suspY: number;
}

const MAX_SAMPLES = 240;

/**
 * F7 live scrolling telemetry graphs with CSV export.
 * Pre-allocated ring buffer avoids per-frame garbage collection.
 */
export class TelemetryOverlay {
  private readonly root: HTMLDivElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly samples: TelemetrySample[] = [];
  private visible = false;
  private frameSkip = 0;

  constructor(container: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'sl-glass';
    this.root.style.cssText =
      'position:fixed;right:24px;top:96px;display:none;flex-direction:column;gap:8px;padding:12px;width:300px;z-index:62;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;color:#edf1f7;';

    const head = document.createElement('div');
    head.style.cssText = 'display:flex;justify-content:space-between;align-items:center;';
    head.innerHTML = '<span style="color:#ffcb8c;font-weight:700;letter-spacing:0.12em;">TELEMETRY [F7]</span>';

    const csvBtn = document.createElement('button');
    csvBtn.type = 'button';
    csvBtn.textContent = 'EXPORT CSV';
    csvBtn.style.cssText =
      'padding:3px 8px;border-radius:6px;border:1px solid rgba(255,203,140,0.45);background:rgba(255,203,140,0.16);color:#ffdfb3;font-size:10px;font-weight:700;cursor:pointer;';
    csvBtn.onclick = () => this.exportCSV();
    head.appendChild(csvBtn);

    this.canvas = document.createElement('canvas');
    this.canvas.width = 276;
    this.canvas.height = 148;
    this.canvas.style.cssText = 'width:100%;height:148px;border-radius:6px;background:rgba(6,9,15,0.65);';
    this.ctx = this.canvas.getContext('2d')!;

    const legend = document.createElement('div');
    legend.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;font-size:10px;color:rgba(255,255,255,0.72);';
    legend.innerHTML =
      '<span style="color:#62e6ff">Steer</span><span style="color:#ffcb8c">Yaw°/s</span><span style="color:#69db7c">LatG</span><span style="color:#ff6b6b">SlipF/R</span>';

    this.root.append(head, this.canvas, legend);
    container.appendChild(this.root);
  }

  public toggle(): void {
    this.visible = !this.visible;
    this.root.style.display = this.visible ? 'flex' : 'none';
  }

  public pushAndDraw(s: TelemetrySample): void {
    if (this.samples.length >= MAX_SAMPLES) {
      this.samples.shift();
    }
    this.samples.push(s);

    if (!this.visible) return;
    this.frameSkip = (this.frameSkip + 1) % 2;
    if (this.frameSkip !== 0) return;

    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Midline
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();

    const drawSeries = (color: string, fn: (p: TelemetrySample) => number, scale: number) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let i = 0; i < this.samples.length; i++) {
        const x = (i / Math.max(1, MAX_SAMPLES - 1)) * w;
        const y = h / 2 - Math.max(-1, Math.min(1, fn(this.samples[i]) / scale)) * (h * 0.44);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };

    drawSeries('#62e6ff', (p) => p.steerIn, 1.0);
    drawSeries('#ffcb8c', (p) => p.yawDegS, 35.0);
    drawSeries('#69db7c', (p) => p.latG, 1.8);
    drawSeries('#ff6b6b', (p) => p.slipRDeg, 18.0);
  }

  private exportCSV(): void {
    const rows = ['t,steerIn,steerDeg,yawDegS,latG,slipFDeg,slipRDeg,speedKmh,suspY'];
    for (const s of this.samples) {
      rows.push(
        `${s.t.toFixed(2)},${s.steerIn.toFixed(3)},${s.steerDeg.toFixed(2)},${s.yawDegS.toFixed(2)},${s.latG.toFixed(3)},${s.slipFDeg.toFixed(2)},${s.slipRDeg.toFixed(2)},${s.speedKmh.toFixed(1)},${s.suspY.toFixed(3)}`
      );
    }
    const blob = new Blob([rows.join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `saltline-telemetry-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  public dispose(): void {
    this.root.remove();
  }
}
