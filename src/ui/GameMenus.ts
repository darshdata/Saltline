import {
  AIDifficulty,
  formatRaceTime,
  GameFlowState,
  GameMode,
  getTargetForSelection,
  RunResult,
  StageSelection,
} from '../game/GameState';
import { PASSO_SERA_STAGES } from '../world/route';

export interface GameMenusCallbacks {
  onSelectMode: (mode: GameMode) => void;
  onStartStage: (stage: StageSelection, difficulty: AIDifficulty) => void;
  onOpenGarage: () => void;
  onOpenSettings: () => void;
  onOpenCredits: () => void;
  onUIClick: () => void;
  onResume: () => void;
  onRestart: () => void;
  onQuitToMenu: () => void;
  onNextStage: (nextStage: StageSelection) => void;
  getUnlockedStages: () => number[];
  getBestTime: (sel: StageSelection) => number | null;
  getPoints: () => number;
}

/**
 * Complete translucent dark-glass menu & flow screens for SALTLINE — Passo Sera:
 * Main Menu -> Mode/Stage Select -> Countdown (3-2-1-GO) -> Pause -> Results.
 */
export class GameMenus {
  private readonly root: HTMLDivElement;
  private readonly mainMenu: HTMLDivElement;
  private readonly selectMenu: HTMLDivElement;
  private readonly stageGrid: HTMLDivElement;
  private readonly pointsEl: HTMLSpanElement;
  private readonly countdownEl: HTMLDivElement;
  private readonly pauseMenu: HTMLDivElement;
  private readonly resultsMenu: HTMLDivElement;
  private readonly resultsBody: HTMLDivElement;
  private readonly diffButtons = new Map<AIDifficulty, HTMLButtonElement>();
  private readonly callbacks: GameMenusCallbacks;

  private selectedDiff: AIDifficulty = 'medium';

  constructor(container: HTMLElement, callbacks: GameMenusCallbacks) {
    this.callbacks = callbacks;

    this.root = document.createElement('div');
    this.root.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:40;font-family:system-ui,-apple-system,sans-serif;color:#edf1f7;';

    // 1. Main Menu
    this.mainMenu = makeBackdrop();
    const mmCard = makeCard('380px');
    mmCard.innerHTML = `
      <div style="font-size:11px;letter-spacing:0.28em;color:#ffcb8c;font-weight:700;">PASSO SERA · 24 KM</div>
      <div style="font-size:44px;font-weight:800;letter-spacing:0.14em;line-height:1.05;margin-top:2px;">SALTLINE</div>
      <div style="font-size:12px;color:rgba(255,255,255,0.62);margin-bottom:6px;">Alpine Lake to Punta Stella</div>
    `;
    this.pointsEl = document.createElement('span');
    this.pointsEl.style.cssText = 'font-size:11px;color:#ffdfb3;font-weight:700;letter-spacing:0.12em;';
    mmCard.appendChild(this.pointsEl);

    const btnTT = makePrimaryBtn('TIME TRIAL');
    btnTT.onclick = () => {
      this.callbacks.onSelectMode('time_trial');
    };
    const btnRace = makePrimaryBtn('RACE (5 AI)');
    btnRace.onclick = () => {
      this.callbacks.onSelectMode('race');
    };
    const btnFree = makeGhostBtn('FREE DRIVE');
    btnFree.onclick = () => {
      this.callbacks.onSelectMode('free_drive');
    };
    const btnGar = makeGhostBtn('GARAGE [G]');
    btnGar.onclick = () => {
      this.callbacks.onUIClick();
      this.callbacks.onOpenGarage();
    };
    const subRow = document.createElement('div');
    subRow.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:8px;';
    const btnSettings = makeGhostBtn('SETTINGS');
    btnSettings.onclick = () => {
      this.callbacks.onUIClick();
      this.callbacks.onOpenSettings();
    };
    const btnCredits = makeGhostBtn('CREDITS');
    btnCredits.onclick = () => {
      this.callbacks.onUIClick();
      this.callbacks.onOpenCredits();
    };
    subRow.append(btnSettings, btnCredits);

    mmCard.append(btnTT, btnRace, btnFree, btnGar, subRow);
    this.mainMenu.appendChild(mmCard);

    // 2. Stage Select
    this.selectMenu = makeBackdrop();
    const smCard = makeCard('620px');
    const smHead = document.createElement('div');
    smHead.style.cssText = 'display:flex;justify-content:space-between;align-items:center;';
    smHead.innerHTML = '<div><div style="font-size:10px;letter-spacing:0.2em;color:#ffcb8c;font-weight:700;">SELECT STAGE</div><div style="font-size:22px;font-weight:800;">PASSO SERA</div></div>';
    const backBtn = makeGhostBtn('BACK');
    backBtn.style.padding = '6px 12px';
    backBtn.onclick = () => this.callbacks.onQuitToMenu();
    smHead.appendChild(backBtn);
    smCard.appendChild(smHead);

    // AI Difficulty row
    const diffRow = document.createElement('div');
    diffRow.style.cssText = 'display:flex;align-items:center;gap:6px;font-size:10px;color:rgba(255,255,255,0.6);';
    diffRow.innerHTML = '<span style="letter-spacing:0.14em;font-weight:700;margin-right:4px;">AI</span>';
    for (const d of ['easy', 'medium', 'hard'] as AIDifficulty[]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = d.toUpperCase();
      b.style.cssText = 'padding:4px 10px;border-radius:6px;border:1px solid rgba(255,255,255,0.16);background:rgba(255,255,255,0.06);color:#edf1f7;font-size:10px;font-weight:700;cursor:pointer;';
      b.onclick = () => {
        this.selectedDiff = d;
        this.refreshDiffButtons();
      };
      this.diffButtons.set(d, b);
      diffRow.appendChild(b);
    }
    smCard.appendChild(diffRow);

    this.stageGrid = document.createElement('div');
    this.stageGrid.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:8px;';
    smCard.appendChild(this.stageGrid);
    this.selectMenu.appendChild(smCard);

    // 3. Countdown
    this.countdownEl = document.createElement('div');
    this.countdownEl.style.cssText =
      'position:fixed;inset:0;display:none;align-items:center;justify-content:center;font-size:96px;font-weight:900;color:#ffdfb3;text-shadow:0 8px 40px rgba(0,0,0,0.65);pointer-events:none;';

    // 4. Pause Menu
    this.pauseMenu = makeBackdrop();
    const pmCard = makeCard('300px');
    pmCard.innerHTML = '<div style="font-size:11px;letter-spacing:0.24em;color:#ffcb8c;font-weight:700;">PAUSED</div>';
    const resumeBtn = makePrimaryBtn('RESUME [ESC]');
    resumeBtn.onclick = () => this.callbacks.onResume();
    const restartBtn = makeGhostBtn('RESTART');
    restartBtn.onclick = () => this.callbacks.onRestart();
    const pGarBtn = makeGhostBtn('GARAGE');
    pGarBtn.onclick = () => this.callbacks.onOpenGarage();
    const quitBtn = makeGhostBtn('QUIT TO MENU');
    quitBtn.onclick = () => this.callbacks.onQuitToMenu();
    pmCard.append(resumeBtn, restartBtn, pGarBtn, quitBtn);
    this.pauseMenu.appendChild(pmCard);

    // 5. Results Menu
    this.resultsMenu = makeBackdrop();
    const rmCard = makeCard('420px');
    this.resultsBody = document.createElement('div');
    this.resultsBody.style.cssText = 'display:flex;flex-direction:column;gap:8px;';
    rmCard.appendChild(this.resultsBody);
    this.resultsMenu.appendChild(rmCard);

    this.root.append(this.mainMenu, this.selectMenu, this.countdownEl, this.pauseMenu, this.resultsMenu);
    container.appendChild(this.root);
    this.refreshDiffButtons();
    this.setState('menu');
  }

  public setState(state: GameFlowState): void {
    this.mainMenu.style.display = state === 'menu' ? 'flex' : 'none';
    this.selectMenu.style.display = state === 'select' ? 'flex' : 'none';
    this.countdownEl.style.display = state === 'countdown' ? 'flex' : 'none';
    this.pauseMenu.style.display = state === 'paused' ? 'flex' : 'none';
    this.resultsMenu.style.display = state === 'results' ? 'flex' : 'none';

    if (state === 'menu') {
      this.pointsEl.textContent = `${this.callbacks.getPoints().toLocaleString()} PTS`;
    } else if (state === 'select') {
      this.rebuildStageGrid();
    }
  }

  public setCountdownText(text: string): void {
    this.countdownEl.textContent = text;
  }

  public showResults(res: RunResult): void {
    this.resultsBody.innerHTML = '';
    const target = getTargetForSelection(res.stageKey);
    const medalColor =
      res.medal === 'gold'
        ? '#ffd43b'
        : res.medal === 'silver'
          ? '#ced4da'
          : res.medal === 'bronze'
            ? '#d98a4a'
            : 'rgba(255,255,255,0.45)';

    const header = document.createElement('div');
    header.innerHTML = `
      <div style="font-size:10px;letter-spacing:0.22em;color:#ffcb8c;font-weight:700;">${target.label.toUpperCase()}</div>
      <div style="font-size:32px;font-weight:900;margin-top:2px;">${res.mode === 'race' ? `P${res.position} FINISH` : 'RUN COMPLETE'}</div>
      <div style="font-size:18px;font-weight:800;color:${medalColor};margin-top:2px;">${res.medal.toUpperCase()} MEDAL${res.isNewBest ? ' · NEW BEST!' : ''}</div>
    `;
    this.resultsBody.appendChild(header);

    const stats = document.createElement('div');
    stats.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:6px;padding:10px;border-radius:10px;background:rgba(255,255,255,0.05);font-size:12px;';
    stats.innerHTML = `
      <div><span style="color:rgba(255,255,255,0.55)">Time</span><br/><b>${formatRaceTime(res.timeSec)}</b></div>
      <div><span style="color:rgba(255,255,255,0.55)">Best</span><br/><b>${res.bestTimeSec ? formatRaceTime(res.bestTimeSec) : '—'}</b></div>
      <div><span style="color:rgba(255,255,255,0.55)">Points</span><br/><b>+${res.pointsEarned} PTS</b></div>
      <div><span style="color:rgba(255,255,255,0.55)">Clean Bonus</span><br/><b>+${res.cleanBonus}</b></div>
    `;
    this.resultsBody.appendChild(stats);

    if (res.unlockedNextStage) {
      const unlockNote = document.createElement('div');
      unlockNote.style.cssText = 'font-size:11px;color:#8ce99a;font-weight:700;text-align:center;';
      unlockNote.textContent = `Stage ${res.unlockedNextStage} Unlocked!`;
      this.resultsBody.appendChild(unlockNote);
    }

    const replayBtn = makePrimaryBtn('REPLAY');
    replayBtn.onclick = () => this.callbacks.onRestart();
    this.resultsBody.appendChild(replayBtn);

    if (typeof res.stageKey === 'number' && res.stageKey < 6) {
      const nextBtn = makeGhostBtn(`NEXT STAGE (${res.stageKey + 1})`);
      nextBtn.onclick = () => this.callbacks.onNextStage((res.stageKey as number + 1) as StageSelection);
      this.resultsBody.appendChild(nextBtn);
    }

    const menuBtn = makeGhostBtn('MAIN MENU');
    menuBtn.onclick = () => this.callbacks.onQuitToMenu();
    this.resultsBody.appendChild(menuBtn);
  }

  private rebuildStageGrid(): void {
    this.stageGrid.innerHTML = '';
    const unlocked = this.callbacks.getUnlockedStages();
    const list: StageSelection[] = [1, 2, 3, 4, 5, 6, 'full'];

    for (const sel of list) {
      const target = getTargetForSelection(sel);
      const isUnlocked = sel === 'full' ? unlocked.length >= 6 || unlocked.includes(6) : unlocked.includes(sel);
      const best = this.callbacks.getBestTime(sel);
      const stMeta = typeof sel === 'number' ? PASSO_SERA_STAGES[sel - 1] : null;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.disabled = !isUnlocked;
      btn.style.cssText = [
        'display:flex',
        'flex-direction:column',
        'align-items:flex-start',
        'gap:2px',
        'padding:10px 12px',
        'border-radius:10px',
        `border:1px solid ${isUnlocked ? 'rgba(255,203,140,0.28)' : 'rgba(255,255,255,0.08)'}`,
        `background:${isUnlocked ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.02)'}`,
        `color:${isUnlocked ? '#edf1f7' : 'rgba(255,255,255,0.35)'}`,
        `cursor:${isUnlocked ? 'pointer' : 'not-allowed'}`,
        'text-align:left',
        sel === 'full' ? 'grid-column:span 2' : '',
      ].join(';');
      btn.innerHTML = `
        <span style="font-size:12px;font-weight:700;">${target.label}${isUnlocked ? '' : ' · LOCKED'}</span>
        <span style="font-size:10px;color:rgba(255,255,255,0.58);">${stMeta ? stMeta.subtitle : 'All 6 Stages'} · Gold ${formatRaceTime(target.gold)}</span>
        <span style="font-size:10px;color:#ffdfb3;">Best: ${best !== null ? formatRaceTime(best) : '—'}</span>
      `;
      if (isUnlocked) {
        btn.onclick = () => this.callbacks.onStartStage(sel, this.selectedDiff);
      }
      this.stageGrid.appendChild(btn);
    }
  }

  private refreshDiffButtons(): void {
    for (const [d, btn] of this.diffButtons.entries()) {
      const active = d === this.selectedDiff;
      btn.style.background = active ? 'rgba(255,203,140,0.24)' : 'rgba(255,255,255,0.06)';
      btn.style.borderColor = active ? 'rgba(255,203,140,0.6)' : 'rgba(255,255,255,0.16)';
      btn.style.color = active ? '#ffdfb3' : 'rgba(255,255,255,0.72)';
    }
  }

  public dispose(): void {
    this.root.remove();
  }
}

function makeBackdrop(): HTMLDivElement {
  const el = document.createElement('div');
  el.style.cssText =
    'position:fixed;inset:0;display:none;align-items:center;justify-content:center;background:radial-gradient(circle, rgba(9,13,22,0.34) 0%, rgba(9,13,22,0.72) 100%);pointer-events:auto;';
  return el;
}

function makeCard(width: string): HTMLDivElement {
  const el = document.createElement('div');
  el.style.cssText = `width:${width};max-width:92vw;display:flex;flex-direction:column;gap:10px;padding:24px;border-radius:16px;background:rgba(10,14,22,0.82);border:1px solid rgba(255,203,140,0.28);backdrop-filter:blur(14px);box-shadow:0 24px 60px rgba(0,0,0,0.48);`;
  return el;
}

function makePrimaryBtn(label: string): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = label;
  b.style.cssText =
    'padding:11px 16px;border-radius:10px;border:none;background:linear-gradient(90deg,#ffbe6b,#ff8f4a);color:#10141c;font-size:12px;font-weight:800;letter-spacing:0.15em;cursor:pointer;';
  return b;
}

function makeGhostBtn(label: string): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = label;
  b.style.cssText =
    'padding:9px 14px;border-radius:10px;border:1px solid rgba(255,255,255,0.16);background:rgba(255,255,255,0.06);color:#edf1f7;font-size:11px;font-weight:700;letter-spacing:0.14em;cursor:pointer;';
  return b;
}
