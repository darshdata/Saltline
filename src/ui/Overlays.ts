/**
 * Auxiliary HUD & accessibility overlays:
 * - Loading screen with smooth progress bar
 * - Stage Intro Card (animated left-anchored badge when entering a new stage)
 * - Wrong-Way warning pulse
 * - Credits modal
 * - Photo Mode toolbar (filters + PNG screenshot download)
 * - Mobile touch controls (steer pads + brake/gas pedals)
 */
export const STAGE_ACCENTS: readonly string[] = [
  '#66c2e8', // 1: Lago di Sera
  '#6cc070', // 2: Bosco Alpino
  '#c2d6e8', // 3: Passo Sera
  '#f0a94f', // 4: Val del Sole
  '#48b8d6', // 5: Costiera
  '#f08c6e', // 6: Punta Stella
];

export class GameOverlays {
  private readonly loadingEl: HTMLDivElement;
  private readonly loadingBar: HTMLDivElement;
  private readonly loadingLabel: HTMLDivElement;
  private readonly stageCard: HTMLDivElement;
  private readonly wrongWayEl: HTMLDivElement;
  private readonly creditsEl: HTMLDivElement;
  private readonly photoBar: HTMLDivElement;
  private readonly touchPad: HTMLDivElement;
  private touchState = { throttle: 0, brake: 0, steering: 0 };

  constructor(
    container: HTMLElement,
    onTouchChange: (throttle: number, brake: number, steering: number) => void,
    onScreenshot: () => void,
    onCloseCredits: () => void
  ) {
    // 1. Loading Screen
    this.loadingEl = document.createElement('div');
    this.loadingEl.style.cssText =
      'position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:#090d16;z-index:90;transition:opacity 450ms ease;';
    this.loadingEl.innerHTML =
      '<div class="sl-display" style="font-size:48px;font-weight:800;letter-spacing:0.22em;color:#edf1f7;">SALTLINE</div>';
    const barTrack = document.createElement('div');
    barTrack.style.cssText = 'width:260px;height:5px;border-radius:99px;background:rgba(255,255,255,0.12);overflow:hidden;';
    this.loadingBar = document.createElement('div');
    this.loadingBar.style.cssText = 'width:15%;height:100%;background:var(--stage-accent);transition:width 220ms ease;';
    barTrack.appendChild(this.loadingBar);
    this.loadingLabel = document.createElement('div');
    this.loadingLabel.style.cssText = 'font-size:12px;color:rgba(255,255,255,0.62);letter-spacing:0.12em;';
    this.loadingLabel.textContent = 'PREPARING PASSO SERA...';
    this.loadingEl.append(barTrack, this.loadingLabel);

    // 2. Stage Intro Card
    this.stageCard = document.createElement('div');
    this.stageCard.className = 'sl-glass';
    this.stageCard.style.cssText =
      'position:fixed;left:28px;top:116px;padding:12px 18px;border-left:4px solid var(--stage-accent);display:none;flex-direction:column;gap:2px;pointer-events:none;z-index:22;';

    // 3. Wrong-Way Warning
    this.wrongWayEl = document.createElement('div');
    this.wrongWayEl.className = 'sl-wrong-way-anim';
    this.wrongWayEl.style.cssText =
      'position:fixed;top:92px;left:50%;display:none;padding:8px 20px;border-radius:99px;background:rgba(210,36,42,0.88);color:#fff;font-size:14px;font-weight:800;letter-spacing:0.2em;pointer-events:none;z-index:28;';
    this.wrongWayEl.textContent = 'WRONG WAY';

    // 4. Credits Modal
    this.creditsEl = document.createElement('div');
    this.creditsEl.style.cssText =
      'position:fixed;inset:0;display:none;align-items:center;justify-content:center;background:rgba(9,13,22,0.72);z-index:55;';
    const cCard = document.createElement('div');
    cCard.className = 'sl-glass';
    cCard.style.cssText = 'width:400px;max-width:92vw;padding:24px;display:flex;flex-direction:column;gap:10px;font-size:13px;color:#edf1f7;';
    cCard.innerHTML = `
      <div class="sl-display" style="font-size:28px;font-weight:800;color:var(--stage-accent);">CREDITS</div>
      <div><b>SALTLINE · Passo Sera</b> — Three.js + TypeScript + Vite</div>
      <div style="color:var(--text-muted);line-height:1.5;">Procedural PBR materials, atmospheric sky shader, 3-cascade CSM shadows, 120 Hz Pacejka-lite physics, Web Audio synth engine & 24 km authored route.</div>
      <div style="color:var(--text-muted);font-size:12px;">External .glb model attributions are tracked in <code>CREDITS.md</code>.</div>
    `;
    const cClose = document.createElement('button');
    cClose.type = 'button';
    cClose.textContent = 'CLOSE';
    cClose.style.cssText =
      'padding:10px;border-radius:10px;border:none;background:var(--stage-accent);color:#10141c;font-weight:800;letter-spacing:0.14em;cursor:pointer;';
    cClose.onclick = () => {
      this.creditsEl.style.display = 'none';
      onCloseCredits();
    };
    cCard.appendChild(cClose);
    this.creditsEl.appendChild(cCard);

    // 5. Photo Mode Toolbar
    this.photoBar = document.createElement('div');
    this.photoBar.className = 'sl-glass';
    this.photoBar.style.cssText =
      'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);display:none;align-items:center;gap:8px;padding:10px 14px;z-index:35;font-size:12px;';
    const filters = ['none', 'golden', 'noir', 'vintage', 'vivid'];
    for (const f of filters) {
      const fb = document.createElement('button');
      fb.type = 'button';
      fb.textContent = f.toUpperCase();
      fb.style.cssText =
        'padding:6px 10px;border-radius:8px;border:1px solid rgba(255,255,255,0.18);background:rgba(255,255,255,0.08);color:#edf1f7;font-size:12px;font-weight:700;cursor:pointer;';
      fb.onclick = () => {
        document.body.classList.remove('pm-golden', 'pm-noir', 'pm-vintage', 'pm-vivid');
        if (f !== 'none') document.body.classList.add(`pm-${f}`);
      };
      this.photoBar.appendChild(fb);
    }
    const snapBtn = document.createElement('button');
    snapBtn.type = 'button';
    snapBtn.textContent = 'SAVE PNG';
    snapBtn.style.cssText =
      'padding:6px 12px;border-radius:8px;border:none;background:var(--stage-accent);color:#10141c;font-size:12px;font-weight:800;cursor:pointer;';
    snapBtn.onclick = onScreenshot;
    this.photoBar.appendChild(snapBtn);

    // 6. Mobile Touch Controls
    this.touchPad = document.createElement('div');
    this.touchPad.className = 'sl-touch-pad';
    this.touchPad.style.cssText =
      'position:fixed;left:0;right:0;bottom:14px;justify-content:space-between;padding:0 18px;pointer-events:none;z-index:26;';
    const mkPadBtn = (text: string, onDown: () => void, onUp: () => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = text;
      b.style.cssText =
        'width:64px;height:64px;border-radius:50%;background:rgba(10,14,22,0.58);border:1px solid rgba(255,255,255,0.28);color:#fff;font-size:16px;font-weight:800;pointer-events:auto;touch-action:none;';
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        onDown();
        onTouchChange(this.touchState.throttle, this.touchState.brake, this.touchState.steering);
      });
      const release = () => {
        onUp();
        onTouchChange(this.touchState.throttle, this.touchState.brake, this.touchState.steering);
      };
      b.addEventListener('pointerup', release);
      b.addEventListener('pointerleave', release);
      b.addEventListener('pointercancel', release);
      return b;
    };
    const leftGroup = document.createElement('div');
    leftGroup.style.cssText = 'display:flex;gap:12px;';
    leftGroup.append(
      mkPadBtn('◀', () => { this.touchState.steering = -1; }, () => { this.touchState.steering = 0; }),
      mkPadBtn('▶', () => { this.touchState.steering = 1; }, () => { this.touchState.steering = 0; })
    );
    const rightGroup = document.createElement('div');
    rightGroup.style.cssText = 'display:flex;gap:12px;';
    rightGroup.append(
      mkPadBtn('BRK', () => { this.touchState.brake = 1; }, () => { this.touchState.brake = 0; }),
      mkPadBtn('GAS', () => { this.touchState.throttle = 1; }, () => { this.touchState.throttle = 0; })
    );
    this.touchPad.append(leftGroup, rightGroup);

    container.append(
      this.loadingEl,
      this.stageCard,
      this.wrongWayEl,
      this.creditsEl,
      this.photoBar,
      this.touchPad
    );
  }

  public setLoadingProgress(pct: number, label: string): void {
    this.loadingBar.style.width = `${Math.max(8, Math.min(100, pct))}%`;
    this.loadingLabel.textContent = label;
    if (pct >= 100) {
      this.loadingEl.style.opacity = '0';
      this.loadingEl.style.pointerEvents = 'none';
      setTimeout(() => {
        this.loadingEl.style.display = 'none';
      }, 480);
    }
  }

  public showStageCard(stageId: number, name: string, subtitle: string): void {
    const accent = STAGE_ACCENTS[(stageId - 1) % STAGE_ACCENTS.length] ?? '#ffcb8c';
    document.documentElement.style.setProperty('--stage-accent', accent);
    this.stageCard.innerHTML = `
      <div style="font-size:12px;font-weight:700;letter-spacing:0.2em;color:var(--stage-accent);">STAGE ${stageId} / 6</div>
      <div class="sl-display" style="font-size:28px;font-weight:800;line-height:1.05;">${name}</div>
      <div style="font-size:12px;color:var(--text-muted);">${subtitle}</div>
    `;
    this.stageCard.classList.remove('sl-stage-card-anim');
    void this.stageCard.offsetWidth;
    this.stageCard.style.display = 'flex';
    this.stageCard.classList.add('sl-stage-card-anim');
  }

  public setWrongWay(visible: boolean): void {
    this.wrongWayEl.style.display = visible ? 'block' : 'none';
  }

  public setCreditsOpen(open: boolean): void {
    this.creditsEl.style.display = open ? 'flex' : 'none';
  }

  public setPhotoBarVisible(visible: boolean): void {
    this.photoBar.style.display = visible ? 'flex' : 'none';
    if (!visible) {
      document.body.classList.remove('pm-golden', 'pm-noir', 'pm-vintage', 'pm-vivid');
    }
  }

  public dispose(): void {
    this.loadingEl.remove();
    this.stageCard.remove();
    this.wrongWayEl.remove();
    this.creditsEl.remove();
    this.photoBar.remove();
    this.touchPad.remove();
  }
}
