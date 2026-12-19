import { PASSO_SERA_STAGES, ROUTE_LENGTH } from '../world/route';

/**
 * Lightweight 24 km route progress ribbon showing stage boundaries,
 * player position, AI opponents (Race), and Ghost car (Time Trial).
 */
export class MiniMap {
  private readonly root: HTMLDivElement;
  private readonly playerDot: HTMLDivElement;
  private readonly ghostDot: HTMLDivElement;
  private readonly oppDots: HTMLDivElement[] = [];
  private readonly raceHudPill: HTMLDivElement;

  constructor(container: HTMLElement) {
    this.root = document.createElement('div');
    this.root.style.cssText =
      'position:fixed;left:50%;transform:translateX(-50%);bottom:22px;display:none;flex-direction:column;align-items:center;gap:6px;pointer-events:none;z-index:18;font-family:system-ui,-apple-system,sans-serif;';

    this.raceHudPill = document.createElement('div');
    this.raceHudPill.style.cssText =
      'padding:4px 12px;border-radius:99px;background:rgba(10,14,22,0.72);border:1px solid rgba(255,203,140,0.32);font-size:11px;font-weight:700;letter-spacing:0.12em;color:#ffdfb3;';
    this.root.appendChild(this.raceHudPill);

    const track = document.createElement('div');
    track.style.cssText =
      'position:relative;width:300px;height:6px;border-radius:99px;background:rgba(255,255,255,0.16);border:1px solid rgba(255,255,255,0.14);';

    // Stage markers along 24 km ribbon
    for (const st of PASSO_SERA_STAGES) {
      if (st.startDistance <= 0) continue;
      const tick = document.createElement('div');
      tick.style.cssText = `position:absolute;top:-3px;width:2px;height:12px;background:rgba(255,203,140,0.55);left:${(st.startDistance / ROUTE_LENGTH) * 100}%;`;
      track.appendChild(tick);
    }

    // Opponent dots (5)
    for (let i = 0; i < 5; i++) {
      const dot = document.createElement('div');
      dot.style.cssText =
        'position:absolute;top:-2px;width:8px;height:8px;border-radius:50%;background:#ff6b6b;transform:translateX(-50%);display:none;';
      track.appendChild(dot);
      this.oppDots.push(dot);
    }

    // Ghost dot
    this.ghostDot = document.createElement('div');
    this.ghostDot.style.cssText =
      'position:absolute;top:-2px;width:8px;height:8px;border-radius:50%;background:#62e6ff;transform:translateX(-50%);display:none;';
    track.appendChild(this.ghostDot);

    // Player dot
    this.playerDot = document.createElement('div');
    this.playerDot.style.cssText =
      'position:absolute;top:-4px;width:12px;height:12px;border-radius:50%;background:#ffcb8c;border:2px solid #10141c;transform:translateX(-50%);box-shadow:0 0 8px rgba(255,203,140,0.85);';
    track.appendChild(this.playerDot);

    this.root.appendChild(track);
    container.appendChild(this.root);
  }

  public setVisible(visible: boolean): void {
    this.root.style.display = visible ? 'flex' : 'none';
  }

  public update(
    playerDist: number,
    labelText: string,
    opponentDists: number[] | null,
    ghostDist: number | null
  ): void {
    this.raceHudPill.textContent = labelText;
    this.playerDot.style.left = `${Math.max(0, Math.min(100, (playerDist / ROUTE_LENGTH) * 100))}%`;

    if (opponentDists) {
      for (let i = 0; i < this.oppDots.length; i++) {
        if (i < opponentDists.length) {
          this.oppDots[i].style.display = 'block';
          this.oppDots[i].style.left = `${Math.max(0, Math.min(100, (opponentDists[i] / ROUTE_LENGTH) * 100))}%`;
        } else {
          this.oppDots[i].style.display = 'none';
        }
      }
    } else {
      for (const d of this.oppDots) d.style.display = 'none';
    }

    if (ghostDist !== null) {
      this.ghostDot.style.display = 'block';
      this.ghostDot.style.left = `${Math.max(0, Math.min(100, (ghostDist / ROUTE_LENGTH) * 100))}%`;
    } else {
      this.ghostDot.style.display = 'none';
    }
  }

  public dispose(): void {
    this.root.remove();
  }
}
