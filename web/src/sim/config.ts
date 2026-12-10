// Everything tunable lives here. Values are the original game's unless marked.

export interface LevelRow {
  /** Ball Z speed, stage units per tick. */
  speed: number;
  /** Enemy lag divisor: each tick it closes 1/skillFactor of the gap to the ball. */
  skillFactor: number;
  /** Curve divisor: spin = paddle speed / curveAmount. Smaller = more curve. */
  curveAmount: number;
  /** Not in the original: curve divisor for the opponent's returns. Defaults
   *  to curveAmount, which is what the original does. */
  enemyCurveAmount?: number;
}

export interface SimConfig {
  /** Sim rate. All per-tick constants assume this. */
  tickRate: number;

  // Court. `bounds` sits at (25, 25) and its _width/_height are 301 x 201
  // because Flash includes the 1 px stroke (shape 6 bounds -0.5..300.5).
  left: number;
  top: number;
  right: number;
  bottom: number;
  depth: number;

  paddleW: number;
  paddleH: number;
  ballSize: number;

  /** Paddle closes 1/paddleChase of the gap to the pointer each tick. */
  paddleChase: number;
  /** Enemy return-to-centre divisor while the ball moves away from it. */
  enemyReturn: number;

  curveDecay: number;
  /** Extra curve divisor applied to an axis on a wall bounce: (curveDecay-1)*50+1. */
  wallCurveDamp: number;
  serveMinCurve: number;

  /** Half-extents of the centre "accuracy" zone on a paddle. */
  centreX: number;
  centreY: number;

  playerLives: number;
  enemyLives: number;
  /** Practice aid, not in the original: a player miss costs no life. */
  unlimitedLives: boolean;

  hitScore: number;
  hitDegrade: number;
  accuracyBonus: number;
  accuracyDegrade: number;
  curveBonus: number;
  curveDegrade: number;
  superCurveBonus: number;
  superCurveDegrade: number;
  curveThreshold: number;
  superCurveThreshold: number;

  speedBonus: number;
  speedBonusStep: number;
  /** The countdown starts at this and steps when it goes below 0: 10 -> 11 ticks. */
  speedBonusCounter: number;

  // Timeline pacing, in ticks.
  /** "Level" frame 45 to frame 90, where level parameters are applied. */
  levelIntroTicks: number;
  /** Ticks between the miss and the miss clip's frame-20 script. */
  missAnimTicks: number;
  /** Bonus banner length (sprite 62, frames 10..70). */
  bonusBannerTicks: number;

  levels: LevelRow[];

  // --- Confirmed by a traced run of the SWF in Ruffle (test/ruffle.test.ts) ---

  /**
   * Order clips run their per-tick script. The original runs the most recently
   * created clip first: ball -> enemy -> player. 'oldestFirst' is kept only so
   * the effect can be compared.
   */
  clipOrder: 'newestFirst' | 'oldestFirst';
  /**
   * The enemy paddle survives the rewind to "Serve" and keeps its position; it
   * is only re-created on a new level. False re-creates it at centre per serve.
   */
  enemyPersistsAcrossServes: boolean;
}

export const ORIGINAL_LEVELS: LevelRow[] = [
  { speed: 2, skillFactor: 17, curveAmount: 25 },
  { speed: 2.33, skillFactor: 14, curveAmount: 22.5 },
  { speed: 2.66, skillFactor: 11, curveAmount: 20 },
  { speed: 3, skillFactor: 9, curveAmount: 17.5 },
  { speed: 3.33, skillFactor: 7, curveAmount: 15 },
  { speed: 3.66, skillFactor: 5, curveAmount: 12.5 },
  { speed: 4, skillFactor: 3.5, curveAmount: 10 },
  { speed: 4.33, skillFactor: 2.75, curveAmount: 10 },
  { speed: 4.66, skillFactor: 2, curveAmount: 10 },
  { speed: 6, skillFactor: 1, curveAmount: 10 },
];

/**
 * Beta candidate "C" (2026-12-09), 12 levels. Not the original's numbers.
 * Rows 1-6 are the original's. Rows 7-12 come from tools/levels.ts and are
 * kept here as literals (so they can be hand-tuned, and so a replay never
 * depends on Math.pow): ball speed eases 3.66 -> 4.6; curveAmount * speed^2
 * is held at 165, so the same swipe bends the ball along the same arc at
 * every level; skillFactor * speed (how far down the tunnel the opponent
 * lags) eases 18.3 -> 14.5; the opponent's own return curve keeps the
 * original's divisor of 10.
 */
export const BETA_LEVELS: LevelRow[] = [
  ...ORIGINAL_LEVELS.slice(0, 6),
  { speed: 3.82, skillFactor: 4.61, curveAmount: 11.33, enemyCurveAmount: 10 },
  { speed: 3.97, skillFactor: 4.26, curveAmount: 10.45, enemyCurveAmount: 10 },
  { speed: 4.13, skillFactor: 3.94, curveAmount: 9.67, enemyCurveAmount: 10 },
  { speed: 4.29, skillFactor: 3.66, curveAmount: 8.98, enemyCurveAmount: 10 },
  { speed: 4.44, skillFactor: 3.39, curveAmount: 8.36, enemyCurveAmount: 10 },
  { speed: 4.6, skillFactor: 3.15, curveAmount: 7.8, enemyCurveAmount: 10 },
];

export const ORIGINAL: SimConfig = {
  tickRate: 30,
  left: 25,
  top: 25,
  right: 326,
  bottom: 226,
  depth: 75,
  paddleW: 60,
  paddleH: 40,
  ballSize: 30,
  paddleChase: 1.5,
  enemyReturn: 15,
  curveDecay: 1.004,
  wallCurveDamp: (1.004 - 1) * 50 + 1,
  serveMinCurve: 0.01,
  centreX: 7,
  centreY: 5,
  playerLives: 5,
  enemyLives: 3,
  unlimitedLives: false,
  hitScore: 100,
  hitDegrade: 10,
  accuracyBonus: 100,
  accuracyDegrade: 10,
  curveBonus: 50,
  curveDegrade: 5,
  superCurveBonus: 150,
  superCurveDegrade: 15,
  curveThreshold: 0.05,
  superCurveThreshold: 0.1,
  speedBonus: 3000,
  speedBonusStep: 25,
  speedBonusCounter: 10,
  levelIntroTicks: 45,
  missAnimTicks: 19,
  bonusBannerTicks: 60,
  levels: ORIGINAL_LEVELS,
  clipOrder: 'newestFirst',
  enemyPersistsAcrossServes: true,
};

/** Level row for a 1-based level. Past the table the last row repeats (the
 *  original reads `undefined` there and the ball goes NaN). */
export function levelRow(cfg: SimConfig, level: number): LevelRow {
  const i = Math.min(Math.max(level, 1), cfg.levels.length) - 1;
  return cfg.levels[i];
}
