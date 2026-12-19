export const ROUTE_LENGTH = 24000; // 24 km authored route: Passo Sera -> Punta Stella
export const TUNNEL_START = 9650;
export const TUNNEL_END = 10300;
export const LAKE_WATER_Y = 635.5; // Alpine lake surface alongside Stage 1 (road sits at ~640m)

export type StageId = 1 | 2 | 3 | 4 | 5 | 6;

export type RouteBiomeId =
  | 'alpine_lake'
  | 'alpine_forest'
  | 'high_pass'
  | 'vineyards'
  | 'coastal_cliff'
  | 'coastal_town';

export const ROUTE_BIOME_ORDER: readonly RouteBiomeId[] = [
  'alpine_lake',
  'alpine_forest',
  'high_pass',
  'vineyards',
  'coastal_cliff',
  'coastal_town',
];

export const ROUTE_BIOME_INDEX: Readonly<Record<RouteBiomeId, number>> = {
  alpine_lake: 0,
  alpine_forest: 1,
  high_pass: 2,
  vineyards: 3,
  coastal_cliff: 4,
  coastal_town: 5,
};

export interface RouteStage {
  id: StageId;
  name: string;
  subtitle: string;
  startDistance: number;
  endDistance: number;
  biome: RouteBiomeId;
  recommendedTimeSec: number;
}

export interface RouteControlPoint {
  x: number;
  z: number;
  elevation: number; // Game-world Y meters (scaled from ~1,800m alpine lake to sea level)
  bank: number; // Radians; positive tilts right side up (banking into left turns)
  roadHalfWidth: number;
  biome: RouteBiomeId;
}

/**
 * 6 authored stages along the 24 km Passo Sera mountain-to-coast route.
 */
export const PASSO_SERA_STAGES: readonly RouteStage[] = [
  {
    id: 1,
    name: 'Lago di Sera',
    subtitle: 'Alpine Lake Start',
    startDistance: 0,
    endDistance: 3500,
    biome: 'alpine_lake',
    recommendedTimeSec: 105,
  },
  {
    id: 2,
    name: 'Bosco Alpino',
    subtitle: 'Pine Forest Hairpins',
    startDistance: 3500,
    endDistance: 8200,
    biome: 'alpine_forest',
    recommendedTimeSec: 190,
  },
  {
    id: 3,
    name: 'Passo Sera',
    subtitle: 'High Pass & Tunnel',
    startDistance: 8200,
    endDistance: 11800,
    biome: 'high_pass',
    recommendedTimeSec: 130,
  },
  {
    id: 4,
    name: 'Val del Sole',
    subtitle: 'Terraced Vineyards',
    startDistance: 11800,
    endDistance: 18400,
    biome: 'vineyards',
    recommendedTimeSec: 210,
  },
  {
    id: 5,
    name: 'Costiera',
    subtitle: 'Cliffside Coastal Road',
    startDistance: 18400,
    endDistance: 22000,
    biome: 'coastal_cliff',
    recommendedTimeSec: 120,
  },
  {
    id: 6,
    name: 'Punta Stella',
    subtitle: 'Seaside Town & Finish',
    startDistance: 22000,
    endDistance: 24000,
    biome: 'coastal_town',
    recommendedTimeSec: 75,
  },
];

/**
 * Hand-authored ~75 control points for the Passo Sera route.
 * Forward travel runs broadly North (-Z); -right (left of car) faces the alpine
 * lake in Stage 1 and the Mediterranean Sea in Stages 5–6.
 *
 * Elevations represent a believable game-world vertical scale corresponding to
 * ~1,800 m alpine lake descending to near sea level (5.5 m) at Punta Stella,
 * keeping maximum longitudinal gradient <= ~12%.
 *
 * HighwaySpline uniformly arc-length-normalizes the centripetal Catmull-Rom
 * curve to exact [0, 24000] meters.
 */
export const PASSO_SERA_CONTROL_POINTS: readonly RouteControlPoint[] = [
  // ========================================================================
  // (a) STAGE 1 — Lago di Sera: lakeside flat start with gentle curves (10 pts)
  // ========================================================================
  { x: 0, z: 0, elevation: 640, bank: 0.0, roadHalfWidth: 7.4, biome: 'alpine_lake' },
  { x: 8, z: -380, elevation: 640, bank: 0.01, roadHalfWidth: 6.9, biome: 'alpine_lake' },
  { x: 65, z: -760, elevation: 640, bank: 0.025, roadHalfWidth: 6.8, biome: 'alpine_lake' },
  { x: 145, z: -1140, elevation: 641, bank: -0.02, roadHalfWidth: 6.8, biome: 'alpine_lake' },
  { x: 110, z: -1520, elevation: 641, bank: -0.028, roadHalfWidth: 6.8, biome: 'alpine_lake' },
  { x: 25, z: -1900, elevation: 642, bank: 0.015, roadHalfWidth: 6.8, biome: 'alpine_lake' },
  { x: -18, z: -2290, elevation: 642, bank: 0.022, roadHalfWidth: 6.8, biome: 'alpine_lake' },
  { x: 40, z: -2680, elevation: 643, bank: 0.02, roadHalfWidth: 6.7, biome: 'alpine_lake' },
  { x: 120, z: -3060, elevation: 644, bank: 0.0, roadHalfWidth: 6.6, biome: 'alpine_lake' },
  { x: 165, z: -3440, elevation: 646, bank: -0.015, roadHalfWidth: 6.4, biome: 'alpine_lake' },

  // ========================================================================
  // (b) STAGE 2 — Bosco Alpino: pine forest climb with 7 tight hairpins (22 pts)
  // Alternating East/West switchback legs stepping North (-Z) with clean clearance
  // ========================================================================
  { x: 215, z: -3720, elevation: 653, bank: 0.02, roadHalfWidth: 6.0, biome: 'alpine_forest' },
  // Hairpin 1 (right-hand bend heading East -> turns North-West)
  { x: 520, z: -3800, elevation: 662, bank: -0.055, roadHalfWidth: 6.4, biome: 'alpine_forest' },
  { x: 585, z: -3870, elevation: 666, bank: -0.068, roadHalfWidth: 6.6, biome: 'alpine_forest' },
  { x: 500, z: -3955, elevation: 670, bank: -0.05, roadHalfWidth: 6.2, biome: 'alpine_forest' },
  // Hairpin 2 (left-hand bend heading West -> turns North-East)
  { x: 65, z: -4045, elevation: 679, bank: 0.055, roadHalfWidth: 6.4, biome: 'alpine_forest' },
  { x: -10, z: -4120, elevation: 683, bank: 0.068, roadHalfWidth: 6.6, biome: 'alpine_forest' },
  { x: 75, z: -4205, elevation: 687, bank: 0.05, roadHalfWidth: 6.2, biome: 'alpine_forest' },
  // Hairpin 3 (right-hand)
  { x: 515, z: -4295, elevation: 697, bank: -0.055, roadHalfWidth: 6.4, biome: 'alpine_forest' },
  { x: 585, z: -4370, elevation: 701, bank: -0.068, roadHalfWidth: 6.6, biome: 'alpine_forest' },
  { x: 495, z: -4455, elevation: 706, bank: -0.05, roadHalfWidth: 6.2, biome: 'alpine_forest' },
  // Hairpin 4 (left-hand)
  { x: 60, z: -4545, elevation: 716, bank: 0.055, roadHalfWidth: 6.4, biome: 'alpine_forest' },
  { x: -18, z: -4625, elevation: 720, bank: 0.068, roadHalfWidth: 6.6, biome: 'alpine_forest' },
  { x: 70, z: -4710, elevation: 724, bank: 0.05, roadHalfWidth: 6.2, biome: 'alpine_forest' },
  // Hairpin 5 (right-hand)
  { x: 510, z: -4800, elevation: 734, bank: -0.055, roadHalfWidth: 6.4, biome: 'alpine_forest' },
  { x: 582, z: -4878, elevation: 738, bank: -0.068, roadHalfWidth: 6.6, biome: 'alpine_forest' },
  { x: 492, z: -4962, elevation: 742, bank: -0.05, roadHalfWidth: 6.2, biome: 'alpine_forest' },
  // Hairpin 6 (left-hand)
  { x: 55, z: -5052, elevation: 750, bank: 0.055, roadHalfWidth: 6.4, biome: 'alpine_forest' },
  { x: -18, z: -5130, elevation: 753, bank: 0.068, roadHalfWidth: 6.6, biome: 'alpine_forest' },
  { x: 72, z: -5218, elevation: 756, bank: 0.05, roadHalfWidth: 6.2, biome: 'alpine_forest' },
  // Hairpin 7 (right-hand exiting toward high pass)
  { x: 445, z: -5315, elevation: 760, bank: -0.05, roadHalfWidth: 6.3, biome: 'alpine_forest' },
  { x: 488, z: -5410, elevation: 762, bank: -0.045, roadHalfWidth: 6.2, biome: 'alpine_forest' },
  { x: 380, z: -5640, elevation: 760, bank: 0.02, roadHalfWidth: 6.1, biome: 'alpine_forest' },

  // ========================================================================
  // (c) STAGE 3 — Passo Sera: high pass above treeline & tunnel (10 pts)
  // ========================================================================
  { x: 245, z: -5980, elevation: 758, bank: 0.022, roadHalfWidth: 6.2, biome: 'high_pass' },
  { x: 140, z: -6360, elevation: 756, bank: 0.015, roadHalfWidth: 6.2, biome: 'high_pass' },
  { x: 85, z: -6760, elevation: 753, bank: -0.01, roadHalfWidth: 6.2, biome: 'high_pass' },
  { x: 115, z: -7180, elevation: 749, bank: -0.018, roadHalfWidth: 6.1, biome: 'high_pass' },
  // Straight mountain tunnel alignment (~9,650m - 10,300m after arc-length)
  { x: 165, z: -7580, elevation: 744, bank: 0.0, roadHalfWidth: 6.0, biome: 'high_pass' },
  { x: 195, z: -7980, elevation: 737, bank: 0.0, roadHalfWidth: 6.0, biome: 'high_pass' },
  { x: 215, z: -8380, elevation: 730, bank: 0.0, roadHalfWidth: 6.1, biome: 'high_pass' },
  { x: 175, z: -8760, elevation: 722, bank: 0.024, roadHalfWidth: 6.2, biome: 'high_pass' },
  { x: 65, z: -9130, elevation: 714, bank: 0.028, roadHalfWidth: 6.3, biome: 'high_pass' },
  { x: -30, z: -9500, elevation: 706, bank: 0.01, roadHalfWidth: 6.4, biome: 'high_pass' },

  // ========================================================================
  // (d) STAGE 4 — Val del Sole: descending vineyard sweepers (16 pts)
  // Smooth drop from ~706 m down to ~165 m (~8.2% average gradient, max <= 12%)
  // ========================================================================
  { x: -95, z: -9920, elevation: 672, bank: 0.032, roadHalfWidth: 6.4, biome: 'vineyards' },
  { x: -40, z: -10340, elevation: 636, bank: -0.035, roadHalfWidth: 6.4, biome: 'vineyards' },
  { x: 110, z: -10750, elevation: 598, bank: -0.042, roadHalfWidth: 6.4, biome: 'vineyards' },
  { x: 240, z: -11160, elevation: 560, bank: 0.028, roadHalfWidth: 6.4, biome: 'vineyards' },
  { x: 205, z: -11580, elevation: 522, bank: 0.040, roadHalfWidth: 6.5, biome: 'vineyards' },
  { x: 55, z: -11990, elevation: 484, bank: 0.034, roadHalfWidth: 6.5, biome: 'vineyards' },
  { x: -115, z: -12400, elevation: 446, bank: -0.025, roadHalfWidth: 6.5, biome: 'vineyards' },
  { x: -200, z: -12820, elevation: 408, bank: -0.038, roadHalfWidth: 6.5, biome: 'vineyards' },
  { x: -110, z: -13240, elevation: 372, bank: -0.032, roadHalfWidth: 6.5, biome: 'vineyards' },
  { x: 45, z: -13660, elevation: 336, bank: 0.024, roadHalfWidth: 6.5, biome: 'vineyards' },
  { x: 140, z: -14080, elevation: 300, bank: 0.036, roadHalfWidth: 6.5, biome: 'vineyards' },
  { x: 85, z: -14500, elevation: 266, bank: 0.032, roadHalfWidth: 6.5, biome: 'vineyards' },
  { x: -55, z: -14920, elevation: 234, bank: 0.018, roadHalfWidth: 6.5, biome: 'vineyards' },
  { x: -175, z: -15340, elevation: 206, bank: -0.025, roadHalfWidth: 6.6, biome: 'vineyards' },
  { x: -210, z: -15760, elevation: 182, bank: -0.022, roadHalfWidth: 6.6, biome: 'vineyards' },
  { x: -165, z: -16180, elevation: 164, bank: 0.015, roadHalfWidth: 6.6, biome: 'vineyards' },

  // ========================================================================
  // (e) STAGE 5 — Costiera: cliffside coastal road with sea on left (10 pts)
  // ========================================================================
  { x: -95, z: -16580, elevation: 144, bank: 0.022, roadHalfWidth: 6.5, biome: 'coastal_cliff' },
  { x: -55, z: -16980, elevation: 122, bank: -0.028, roadHalfWidth: 6.5, biome: 'coastal_cliff' },
  { x: -110, z: -17380, elevation: 100, bank: 0.034, roadHalfWidth: 6.4, biome: 'coastal_cliff' },
  { x: -215, z: -17770, elevation: 82, bank: 0.026, roadHalfWidth: 6.4, biome: 'coastal_cliff' },
  { x: -245, z: -18170, elevation: 66, bank: -0.030, roadHalfWidth: 6.4, biome: 'coastal_cliff' },
  { x: -175, z: -18560, elevation: 52, bank: -0.032, roadHalfWidth: 6.5, biome: 'coastal_cliff' },
  { x: -105, z: -18960, elevation: 40, bank: 0.020, roadHalfWidth: 6.6, biome: 'coastal_cliff' },
  { x: -125, z: -19360, elevation: 31, bank: 0.026, roadHalfWidth: 6.7, biome: 'coastal_cliff' },
  { x: -195, z: -19750, elevation: 25, bank: -0.015, roadHalfWidth: 6.8, biome: 'coastal_cliff' },
  { x: -225, z: -20140, elevation: 20, bank: 0.0, roadHalfWidth: 7.0, biome: 'coastal_cliff' },

  // ========================================================================
  // (f) STAGE 6 — Punta Stella: seaside town & finish line plaza (7 pts)
  // ========================================================================
  { x: -205, z: -20480, elevation: 16, bank: 0.014, roadHalfWidth: 7.4, biome: 'coastal_town' },
  { x: -165, z: -20820, elevation: 12, bank: -0.012, roadHalfWidth: 7.6, biome: 'coastal_town' },
  { x: -150, z: -21160, elevation: 9, bank: 0.0, roadHalfWidth: 7.8, biome: 'coastal_town' },
  { x: -150, z: -21500, elevation: 6.5, bank: 0.0, roadHalfWidth: 8.2, biome: 'coastal_town' },
  { x: -150, z: -21840, elevation: 5.5, bank: 0.0, roadHalfWidth: 9.2, biome: 'coastal_town' },
  { x: -150, z: -22160, elevation: 5.5, bank: 0.0, roadHalfWidth: 11.2, biome: 'coastal_town' },
  { x: -150, z: -22460, elevation: 5.5, bank: 0.0, roadHalfWidth: 12.2, biome: 'coastal_town' },
];

/**
 * Returns the stage metadata containing `distance` (clamped to [0, ROUTE_LENGTH]).
 */
export function getStageAt(distance: number): RouteStage {
  const d = Math.max(0, Math.min(ROUTE_LENGTH, distance));
  for (let i = 0; i < PASSO_SERA_STAGES.length; i++) {
    const stage = PASSO_SERA_STAGES[i];
    if (d < stage.endDistance || i === PASSO_SERA_STAGES.length - 1) {
      return stage;
    }
  }
  return PASSO_SERA_STAGES[0];
}

export function isInTunnel(distance: number): boolean {
  return distance >= TUNNEL_START && distance <= TUNNEL_END;
}
