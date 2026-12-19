import { PASSO_SERA_STAGES, ROUTE_LENGTH } from '../world/route';

export type GameFlowState =
  | 'boot'
  | 'menu'
  | 'select'
  | 'garage'
  | 'countdown'
  | 'racing'
  | 'paused'
  | 'results';

export type GameMode = 'time_trial' | 'race' | 'free_drive';
export type AIDifficulty = 'easy' | 'medium' | 'hard';
export type MedalTier = 'none' | 'bronze' | 'silver' | 'gold';
export type StageSelection = 'full' | 1 | 2 | 3 | 4 | 5 | 6;

export interface StageTargetTimes {
  key: string;
  label: string;
  startDistance: number;
  endDistance: number;
  gold: number;
  silver: number;
  bronze: number;
}

export interface GhostSample {
  t: number;
  s: number;
  lat: number;
  yaw: number;
}

export interface RunResult {
  mode: GameMode;
  stageKey: StageSelection;
  timeSec: number;
  bestTimeSec: number | null;
  isNewBest: boolean;
  position: number; // 1..6 (1 for time_trial)
  medal: MedalTier;
  pointsEarned: number;
  driftPoints: number;
  overtakePoints: number;
  cleanBonus: number;
  unlockedNextStage: number | null;
  splits: { distance: number; delta: number | null }[];
}

export interface SaveData {
  unlockedStages: number[];
  points: number;
  bestTimes: Record<string, number>;
  bestGhosts: Record<string, GhostSample[]>;
}

const SAVE_KEY = 'saltline_save_v1';

export const STAGE_TARGETS: Record<string, StageTargetTimes> = {
  full: {
    key: 'full',
    label: 'Full Passo Sera (24 km)',
    startDistance: 0,
    endDistance: ROUTE_LENGTH,
    gold: 640,
    silver: 760,
    bronze: 900,
  },
};

for (const st of PASSO_SERA_STAGES) {
  STAGE_TARGETS[String(st.id)] = {
    key: String(st.id),
    label: `${st.id}. ${st.name}`,
    startDistance: st.startDistance,
    endDistance: st.endDistance,
    gold: Math.round(st.recommendedTimeSec * 0.92),
    silver: Math.round(st.recommendedTimeSec * 1.12),
    bronze: Math.round(st.recommendedTimeSec * 1.38),
  };
}

export function getTargetForSelection(sel: StageSelection): StageTargetTimes {
  return STAGE_TARGETS[String(sel)] ?? STAGE_TARGETS.full;
}

export function evaluateMedal(timeSec: number, target: StageTargetTimes): MedalTier {
  if (timeSec <= target.gold) return 'gold';
  if (timeSec <= target.silver) return 'silver';
  if (timeSec <= target.bronze) return 'bronze';
  return 'none';
}

export function formatRaceTime(seconds: number): string {
  const s = Math.max(0, seconds);
  const mins = Math.floor(s / 60);
  const secs = Math.floor(s % 60);
  const hundredths = Math.floor((s - Math.floor(s)) * 100);
  return `${mins}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

export class GameStateManager {
  public state: GameFlowState = 'menu';
  public mode: GameMode = 'time_trial';
  public stage: StageSelection = 1;
  public difficulty: AIDifficulty = 'medium';
  public save: SaveData;

  public raceTime = 0;
  public countdownTimer = 0;
  public activeDriftPoints = 0;
  public overtakeCount = 0;
  public collisionCount = 0;
  public lastResult: RunResult | null = null;

  constructor() {
    this.save = this.loadSave();
  }

  public isStageUnlocked(sel: StageSelection): boolean {
    if (sel === 'full') return this.save.unlockedStages.length >= 6 || this.save.unlockedStages.includes(6);
    return this.save.unlockedStages.includes(sel);
  }

  public getBestTime(sel: StageSelection): number | null {
    const val = this.save.bestTimes[String(sel)];
    return typeof val === 'number' && Number.isFinite(val) ? val : null;
  }

  public getBestGhost(sel: StageSelection): GhostSample[] | null {
    return this.save.bestGhosts[String(sel)] ?? null;
  }

  public completeRun(
    finalTimeSec: number,
    position: number,
    splits: { distance: number; delta: number | null }[],
    recordedGhost?: GhostSample[]
  ): RunResult {
    const key = String(this.stage);
    const target = getTargetForSelection(this.stage);
    const prevBest = this.getBestTime(this.stage);
    const isNewBest = prevBest === null || finalTimeSec < prevBest;
    const medal = evaluateMedal(finalTimeSec, target);

    if (isNewBest) {
      this.save.bestTimes[key] = finalTimeSec;
      if (recordedGhost && recordedGhost.length > 2) {
        this.save.bestGhosts[key] = recordedGhost;
      }
    }

    // Unlock next stage automatically upon finishing
    let unlockedNextStage: number | null = null;
    if (typeof this.stage === 'number' && this.stage < 6) {
      const next = this.stage + 1;
      if (!this.save.unlockedStages.includes(next)) {
        this.save.unlockedStages.push(next);
        this.save.unlockedStages.sort((a, b) => a - b);
        unlockedNextStage = next;
      }
    }

    const medalBonus = medal === 'gold' ? 600 : medal === 'silver' ? 350 : medal === 'bronze' ? 180 : 80;
    const rankBonus = this.mode === 'race' ? Math.max(0, (7 - position) * 120) : 0;
    const driftPoints = Math.round(this.activeDriftPoints);
    const overtakePoints = this.overtakeCount * 75;
    const cleanBonus = this.collisionCount === 0 ? 250 : Math.max(0, 200 - this.collisionCount * 40);
    const pointsEarned = medalBonus + rankBonus + driftPoints + overtakePoints + cleanBonus;

    this.save.points += pointsEarned;
    this.persistSave();

    const result: RunResult = {
      mode: this.mode,
      stageKey: this.stage,
      timeSec: finalTimeSec,
      bestTimeSec: this.save.bestTimes[key] ?? finalTimeSec,
      isNewBest,
      position,
      medal,
      pointsEarned,
      driftPoints,
      overtakePoints,
      cleanBonus,
      unlockedNextStage,
      splits,
    };
    this.lastResult = result;
    this.state = 'results';
    return result;
  }

  private loadSave(): SaveData {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<SaveData>;
        return {
          unlockedStages:
            Array.isArray(parsed.unlockedStages) && parsed.unlockedStages.length > 0
              ? parsed.unlockedStages
              : [1],
          points: typeof parsed.points === 'number' ? parsed.points : 0,
          bestTimes: parsed.bestTimes ?? {},
          bestGhosts: parsed.bestGhosts ?? {},
        };
      }
    } catch {
      // Ignore storage errors
    }
    return {
      unlockedStages: [1],
      points: 0,
      bestTimes: {},
      bestGhosts: {},
    };
  }

  private persistSave(): void {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(this.save));
    } catch {
      // Ignore quota errors
    }
  }
}
