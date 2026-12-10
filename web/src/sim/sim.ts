// Curveball simulation: a 1:1 port of the original ActionScript, one call to
// step() per 30 Hz frame. No DOM, no rendering, no randomness.
//
// Source of each part: ball.as, user_paddle.as, enemy_paddle.as,
// main_timeline.as under decompiled/scripts. Variable names follow the
// original where that helps comparison.

import { depthScale } from './math';
import { ORIGINAL, levelRow, type SimConfig } from './config';

export type Zone = 'UR' | 'UL' | 'BL' | 'BR' | 'C';

export type SimEvent =
  | { type: 'wall'; axis: 'x' | 'y' }
  | { type: 'serve'; zone: Zone }
  | { type: 'playerHit'; zone: Zone }
  | { type: 'enemyHit'; zone: Zone }
  | { type: 'miss'; who: 'player' | 'enemy' }
  | { type: 'bonus'; text: string; points: number }
  | { type: 'levelStart'; level: number }
  | { type: 'ballSpawn' }
  | { type: 'levelClear'; level: number; bonus: number }
  /** Beta rules only: the player's lives were just set back to full. */
  | { type: 'secondWind' }
  | { type: 'gameOver'; score: number; level: number };

/** One tick of input. x, y are the pointer in 350x250 stage units. */
export interface Input {
  x: number;
  y: number;
  /** True on the tick a serve press happened. */
  serve: boolean;
}

export interface Ball {
  x: number;
  y: number;
  z: number;
  speedX: number;
  speedY: number;
  speedZ: number;
  curveX: number;
  curveY: number;
  /** Level speed read when the ball was created. */
  speed: number;
  curveAmount: number;
  /** Divisor for the opponent's return curve; the original uses curveAmount. */
  enemyCurveAmount: number;
  /** The clip as last drawn: what Flash's hitTest sees. */
  clipX: number;
  clipY: number;
  clipSize: number;
  /** Paddle values cached by the last tick; the serve handler reads these. */
  pPosX: number;
  pPosY: number;
  pSpeedX: number;
  pSpeedY: number;
  hasTicked: boolean;
  /** `ballStop`: set on a miss, the clip then plays its 20-frame flash. */
  stopped: boolean;
  missTicks: number;
  fresh: boolean;
}

export interface Enemy {
  x: number;
  y: number;
  oldX: number;
  oldY: number;
  skillFactor: number;
  clipX: number;
  clipY: number;
  clipW: number;
  clipH: number;
  fresh: boolean;
}

export interface Player {
  x: number;
  y: number;
  oldX: number;
  oldY: number;
}

export type Phase = 'levelIntro' | 'serveIntro' | 'play' | 'gameOver';

export interface State {
  cfg: SimConfig;
  tick: number;
  phase: Phase;
  phaseTicks: number;

  level: number;
  score: number;
  playerLives: number;
  enemyLives: number;

  // world.* level parameters, applied on "Level" frame 90
  speed: number;
  skillFactor: number;
  curveAmount: number;
  enemyCurveAmount: number;

  // diminishing rally bonuses
  hitScore: number;
  curveBonus: number;
  superCurveBonus: number;
  accuracyBonus: number;

  // speed bonus
  bonusCounter: number;
  bonusDisplay: number;

  // values clips publish for each other (world.* and _parent.ball*)
  paddlePosX: number;
  paddlePosY: number;
  paddleSpeedX: number;
  paddleSpeedY: number;
  enemyPosX: number;
  enemyPosY: number;
  enemySpeedX: number;
  enemySpeedY: number;
  ballPosX: number;
  ballPosY: number;
  ballPosZ: number;
  ballDirZ: number;

  player: Player;
  enemy: Enemy | null;
  ball: Ball | null;

  /** Bonus banner text and ticks left, for the HUD. */
  bannerText: string;
  bannerTicks: number;
}

export function centreX(cfg: SimConfig): number {
  return (cfg.right - cfg.left) / 2 + cfg.left;
}
export function centreY(cfg: SimConfig): number {
  return (cfg.bottom - cfg.top) / 2 + cfg.top;
}

/** `startLevel` above 1 is a practice aid; the original always starts at 1. */
export function createGame(cfg: SimConfig = ORIGINAL, startLevel = 1): State {
  const wx = centreX(cfg);
  const wy = centreY(cfg);
  const level = Math.max(1, Math.floor(startLevel));
  const row = levelRow(cfg, level);
  return {
    cfg,
    tick: 0,
    phase: 'levelIntro',
    phaseTicks: 0,
    level,
    score: 0,
    playerLives: cfg.playerLives,
    enemyLives: cfg.enemyLives,
    speed: row.speed,
    skillFactor: row.skillFactor,
    curveAmount: row.curveAmount,
    enemyCurveAmount: row.enemyCurveAmount ?? row.curveAmount,
    hitScore: cfg.hitScore,
    curveBonus: cfg.curveBonus,
    superCurveBonus: cfg.superCurveBonus,
    accuracyBonus: cfg.accuracyBonus,
    bonusCounter: cfg.speedBonusCounter,
    bonusDisplay: cfg.speedBonus,
    paddlePosX: wx,
    paddlePosY: wy,
    paddleSpeedX: 0,
    paddleSpeedY: 0,
    enemyPosX: wx,
    enemyPosY: wy,
    enemySpeedX: 0,
    enemySpeedY: 0,
    ballPosX: wx,
    ballPosY: wy,
    ballPosZ: 0,
    ballDirZ: 0,
    player: { x: wx, y: wy, oldX: wx, oldY: wy },
    enemy: null,
    ball: null,
    bannerText: '',
    bannerTicks: 0,
  };
}

// ---------------------------------------------------------------------------

function hitZone(x: number, y: number, px: number, py: number, cfg: SimConfig): Zone {
  if (x > px + cfg.centreX) return y < py ? 'UR' : 'BR';
  if (x < px - cfg.centreX) return y < py ? 'UL' : 'BL';
  if (y <= py + cfg.centreY) {
    if (y >= py - cfg.centreY) return 'C';
    return x >= px ? 'UR' : 'UL';
  }
  return x >= px ? 'BR' : 'BL';
}

/** Flash hitTest(clip): do the two bounding boxes overlap on the stage. */
function boxesOverlap(
  ax: number, ay: number, aw: number, ah: number,
  bx: number, by: number, bw: number, bh: number,
): boolean {
  return (
    ax - aw / 2 < bx + bw / 2 &&
    ax + aw / 2 > bx - bw / 2 &&
    ay - ah / 2 < by + bh / 2 &&
    ay + ah / 2 > by - bh / 2
  );
}

function ballHitsPlayer(s: State, b: Ball): boolean {
  const c = s.cfg;
  return boxesOverlap(b.clipX, b.clipY, b.clipSize, b.clipSize, s.player.x, s.player.y, c.paddleW, c.paddleH);
}

function ballHitsEnemy(b: Ball, e: Enemy): boolean {
  return boxesOverlap(b.clipX, b.clipY, b.clipSize, b.clipSize, e.clipX, e.clipY, e.clipW, e.clipH);
}

function banner(s: State, text: string, points: number, events: SimEvent[]): void {
  s.bannerText = text;
  s.bannerTicks = s.cfg.bonusBannerTicks;
  events.push({ type: 'bonus', text, points });
}

function awardAccuracy(s: State, events: SimEvent[]): void {
  const pts = s.accuracyBonus;
  s.score += pts;
  s.accuracyBonus = Math.max(0, s.accuracyBonus - s.cfg.accuracyDegrade);
  banner(s, 'Accuracy Bonus!', pts, events);
}

function awardCurve(s: State, events: SimEvent[]): void {
  const pts = s.curveBonus;
  s.score += pts;
  s.curveBonus = Math.max(0, s.curveBonus - s.cfg.curveDegrade);
  banner(s, 'Curve Bonus!', pts, events);
}

/** The curve-bonus ladder, identical for a serve and a return. Note the
 *  asymmetry: a big Y curve with a small X curve is only a Curve Bonus. */
function awardCurveBonuses(s: State, b: Ball, events: SimEvent[]): void {
  const c = s.cfg;
  const ax = Math.abs(b.curveX);
  const ay = Math.abs(b.curveY);
  if (ax > c.superCurveThreshold) {
    if (ay > c.superCurveThreshold) {
      const pts = s.superCurveBonus;
      s.score += pts;
      s.superCurveBonus = Math.max(0, s.superCurveBonus - c.superCurveDegrade);
      banner(s, 'Super Curve Bonus!', pts, events);
    } else {
      awardCurve(s, events);
    }
  } else if (ay > c.curveThreshold) {
    awardCurve(s, events);
  } else if (ax > c.curveThreshold) {
    awardCurve(s, events);
  }
}

function spawnEnemy(s: State): void {
  const c = s.cfg;
  const wx = centreX(c);
  const wy = centreY(c);
  const sc = depthScale(c.depth);
  s.enemy = {
    x: wx, y: wy, oldX: wx, oldY: wy,
    skillFactor: s.skillFactor,
    clipX: wx, clipY: wy,
    clipW: c.paddleW * sc, clipH: c.paddleH * sc,
    fresh: true,
  };
}

function spawnBall(s: State, events: SimEvent[]): void {
  const c = s.cfg;
  const wx = centreX(c);
  const wy = centreY(c);
  s.ball = {
    x: wx, y: wy, z: 0,
    speedX: 0, speedY: 0, speedZ: 0,
    curveX: 0, curveY: 0,
    speed: s.speed, curveAmount: s.curveAmount, enemyCurveAmount: s.enemyCurveAmount,
    clipX: wx, clipY: wy, clipSize: c.ballSize,
    pPosX: 0, pPosY: 0, pSpeedX: 0, pSpeedY: 0,
    hasTicked: false,
    stopped: false, missTicks: 0,
    fresh: true,
  };
  events.push({ type: 'ballSpawn' });
}

/** "Level" frame 90: apply the level row and reset per-level bonuses. */
function applyLevel(s: State, events: SimEvent[]): void {
  const c = s.cfg;
  const row = levelRow(c, s.level);
  s.speed = row.speed;
  s.skillFactor = row.skillFactor;
  s.curveAmount = row.curveAmount;
  s.enemyCurveAmount = row.enemyCurveAmount ?? row.curveAmount;
  s.hitScore = c.hitScore;
  s.curveBonus = c.curveBonus;
  s.superCurveBonus = c.superCurveBonus;
  s.accuracyBonus = c.accuracyBonus;
  s.bonusDisplay = c.speedBonus;
  s.bonusCounter = c.speedBonusCounter;
  events.push({ type: 'levelStart', level: s.level });
}

// --- ball.as: onClipEvent(mouseDown) ---------------------------------------

function serve(s: State, events: SimEvent[]): void {
  const b = s.ball;
  if (!b || b.speedZ !== 0) return;
  // The original reads paddle values cached by the ball's last enterFrame;
  // before the first one they are undefined and the ball would go NaN.
  if (!b.hasTicked) return;
  // No ballStop check, as in the original: a click on the stopped ball during
  // the miss flash still pays serve bonuses.
  if (!ballHitsPlayer(s, b)) return;

  const c = s.cfg;
  const zone = hitZone(b.x, b.y, b.pPosX, b.pPosY, c);
  events.push({ type: 'serve', zone });
  if (zone === 'C') awardAccuracy(s, events);

  b.speedZ = b.speed;
  b.curveX = -b.pSpeedX / b.curveAmount;
  b.curveY = b.pSpeedY / b.curveAmount;
  if (Math.abs(b.curveX) < c.serveMinCurve) {
    b.curveX = b.pPosX < centreX(c) ? c.serveMinCurve : -c.serveMinCurve;
  }
  if (Math.abs(b.curveY) < c.serveMinCurve) {
    b.curveY = b.pPosY > centreY(c) ? c.serveMinCurve : -c.serveMinCurve;
  }
  awardCurveBonuses(s, b, events);
}

// --- ball.as: frame 20 of the miss flash ------------------------------------

function afterMiss(s: State, events: SimEvent[]): void {
  const c = s.cfg;
  if (s.enemyLives < 1) {
    const cleared = s.level;
    const bonus = s.bonusDisplay;
    s.level += 1;
    s.enemyLives = c.enemyLives;
    const every = c.refillLivesEvery ?? 0;
    if (every > 0 && s.level % every === 0 && s.level <= c.levels.length) {
      s.playerLives = c.playerLives;
      events.push({ type: 'secondWind' });
    }
    s.score += bonus;
    s.ball = null;
    s.enemy = null;
    s.phase = 'levelIntro';
    s.phaseTicks = 0;
    events.push({ type: 'levelClear', level: cleared, bonus });
  } else if (s.playerLives < 1) {
    s.ball = null;
    s.enemy = null;
    s.phase = 'gameOver';
    events.push({ type: 'gameOver', score: s.score, level: s.level });
  } else {
    // gotoAndPlay("Serve"): frame 91 now, the ball is placed on frame 92.
    s.ball = null;
    if (!c.enemyPersistsAcrossServes) spawnEnemy(s);
    s.phase = 'serveIntro';
    s.phaseTicks = 0;
  }
}

// --- ball.as: onClipEvent(enterFrame) ---------------------------------------

function tickBall(s: State, events: SimEvent[]): void {
  const b = s.ball;
  if (!b) return;
  if (b.fresh) {
    b.fresh = false;
    return;
  }
  if (b.stopped) {
    b.missTicks += 1;
    if (b.missTicks >= s.cfg.missAnimTicks) afterMiss(s, events);
    return;
  }

  const c = s.cfg;
  const wx = centreX(c);
  const wy = centreY(c);

  b.pSpeedX = s.paddleSpeedX;
  b.pSpeedY = s.paddleSpeedY;
  b.pPosX = s.paddlePosX;
  b.pPosY = s.paddlePosY;
  b.hasTicked = true;
  const eSpeedX = s.enemySpeedX;
  const eSpeedY = s.enemySpeedY;
  const ePosX = s.enemyPosX;
  const ePosY = s.enemyPosY;

  b.speedX += b.curveX;
  b.speedY += b.curveY;
  b.z += b.speedZ;
  b.x += b.speedX;
  b.y -= b.speedY;
  if (b.curveX !== 0) b.curveX /= c.curveDecay;
  if (b.curveY !== 0) b.curveY /= c.curveDecay;

  const radius = c.ballSize / 2;
  if (b.y - radius < c.top) {
    b.y = c.top + radius;
    b.curveY /= c.wallCurveDamp;
    b.speedY = -b.speedY;
    events.push({ type: 'wall', axis: 'y' });
  } else if (b.y + radius > c.bottom) {
    b.y = c.bottom - radius;
    b.curveY /= c.wallCurveDamp;
    b.speedY = -b.speedY;
    events.push({ type: 'wall', axis: 'y' });
  }
  if (b.x - radius < c.left) {
    b.x = c.left + radius;
    b.curveX /= c.wallCurveDamp;
    b.speedX = -b.speedX;
    events.push({ type: 'wall', axis: 'x' });
  } else if (b.x + radius > c.right) {
    b.x = c.right - radius;
    b.curveX /= c.wallCurveDamp;
    b.speedX = -b.speedX;
    events.push({ type: 'wall', axis: 'x' });
  }

  if (b.z > c.depth) {
    // hitTest runs before the ball clip is moved this tick, so b.clip* still
    // holds last tick's box.
    if (s.enemy && ballHitsEnemy(b, s.enemy)) {
      events.push({ type: 'enemyHit', zone: hitZone(b.x, b.y, ePosX, ePosY, c) });
      b.z = c.depth;
      b.curveX = eSpeedX / b.enemyCurveAmount;
      b.curveY = -eSpeedY / b.enemyCurveAmount;
      b.speedZ = -b.speedZ;
    } else {
      b.speedX = b.speedY = b.speedZ = 0;
      b.curveX = b.curveY = 0;
      s.enemyLives -= 1;
      b.stopped = true;
      b.missTicks = 0;
      events.push({ type: 'miss', who: 'enemy' });
    }
  } else if (b.z < 0) {
    if (ballHitsPlayer(s, b)) {
      const zone = hitZone(b.x, b.y, b.pPosX, b.pPosY, c);
      events.push({ type: 'playerHit', zone });
      if (zone === 'C') awardAccuracy(s, events);
      b.z = 0;
      b.curveX = -b.pSpeedX / b.curveAmount;
      b.curveY = b.pSpeedY / b.curveAmount;
      b.speedZ = -b.speedZ;
      s.score += s.hitScore;
      s.hitScore = Math.max(0, s.hitScore - c.hitDegrade);
      awardCurveBonuses(s, b, events);
    } else {
      b.speedX = b.speedY = b.speedZ = 0;
      b.curveX = b.curveY = 0;
      if (!c.unlimitedLives) s.playerLives -= 1;
      s.hitScore = c.hitScore;
      s.curveBonus = c.curveBonus;
      s.superCurveBonus = c.superCurveBonus;
      s.accuracyBonus = c.accuracyBonus;
      b.stopped = true;
      b.missTicks = 0;
      events.push({ type: 'miss', who: 'player' });
    }
  }

  const sc = depthScale(b.z);
  b.clipX = wx - (wx - b.x) * sc;
  b.clipY = wy - (wy - b.y) * sc;
  b.clipSize = c.ballSize * sc;
  s.ballPosX = b.x;
  s.ballPosY = b.y;
  s.ballPosZ = b.z;
  s.ballDirZ = b.speedZ;

  if (b.speedZ !== 0 && s.bonusDisplay > 0) s.bonusCounter -= 1;
  if (s.bonusCounter < 0) {
    s.bonusCounter = c.speedBonusCounter;
    s.bonusDisplay -= c.speedBonusStep;
  }
}

// --- enemy_paddle.as --------------------------------------------------------

function tickEnemy(s: State): void {
  const e = s.enemy;
  if (!e) return;
  if (e.fresh) {
    e.fresh = false;
    return;
  }
  const c = s.cfg;
  const wx = centreX(c);
  const wy = centreY(c);
  if (s.ballDirZ > 0) {
    e.x = e.x - (e.x - s.ballPosX) / e.skillFactor;
    e.y = e.y - (e.y - s.ballPosY) / e.skillFactor;
  } else {
    e.x = e.x - (e.x - wx) / c.enemyReturn;
    e.y = e.y - (e.y - wy) / c.enemyReturn;
  }
  if (e.y - c.paddleH / 2 < c.top) e.y = c.top + c.paddleH / 2;
  else if (e.y + c.paddleH / 2 > c.bottom) e.y = c.bottom - c.paddleH / 2;
  if (e.x - c.paddleW / 2 < c.left) e.x = c.left + c.paddleW / 2;
  else if (e.x + c.paddleW / 2 > c.right) e.x = c.right - c.paddleW / 2;

  const sc = depthScale(c.depth);
  e.clipX = wx - (wx - e.x) * sc;
  e.clipY = wy - (wy - e.y) * sc;
  e.clipW = c.paddleW * sc;
  e.clipH = c.paddleH * sc;
  s.enemySpeedX = e.x - e.oldX;
  s.enemySpeedY = e.y - e.oldY;
  e.oldX = e.x;
  e.oldY = e.y;
  s.enemyPosX = e.x;
  s.enemyPosY = e.y;
}

// --- user_paddle.as ---------------------------------------------------------

function tickPlayer(s: State, input: Input): void {
  const c = s.cfg;
  const p = s.player;
  p.x = p.x - (p.x - input.x) / c.paddleChase;
  p.y = p.y - (p.y - input.y) / c.paddleChase;
  if (p.y - c.paddleH / 2 < c.top) p.y = c.top + c.paddleH / 2;
  else if (p.y + c.paddleH / 2 > c.bottom) p.y = c.bottom - c.paddleH / 2;
  if (p.x - c.paddleW / 2 < c.left) p.x = c.left + c.paddleW / 2;
  else if (p.x + c.paddleW / 2 > c.right) p.x = c.right - c.paddleW / 2;
  s.paddleSpeedX = p.x - p.oldX;
  s.paddleSpeedY = p.y - p.oldY;
  p.oldX = p.x;
  p.oldY = p.y;
  s.paddlePosX = p.x;
  s.paddlePosY = p.y;
}

// ---------------------------------------------------------------------------

/** Advance one 30 Hz frame. Returns what happened, for audio and effects. */
export function step(s: State, input: Input): SimEvent[] {
  const events: SimEvent[] = [];
  if (s.phase === 'gameOver') return events;
  const c = s.cfg;
  s.tick += 1;
  if (s.bannerTicks > 0) s.bannerTicks -= 1;

  // Main timeline.
  if (s.phase === 'levelIntro') {
    s.phaseTicks += 1;
    if (s.phaseTicks === c.levelIntroTicks) applyLevel(s, events);
    if (s.phaseTicks === c.levelIntroTicks + 1) {
      spawnEnemy(s);
      s.phase = 'serveIntro';
      s.phaseTicks = 0;
    }
  } else if (s.phase === 'serveIntro') {
    spawnBall(s, events);
    s.phase = 'play';
    s.phaseTicks = 0;
  }

  // Mouse events arrive between frames.
  if (input.serve) serve(s, events);

  if (c.clipOrder === 'newestFirst') {
    tickBall(s, events);
    tickEnemy(s);
    tickPlayer(s, input);
  } else {
    tickPlayer(s, input);
    tickEnemy(s);
    tickBall(s, events);
  }
  return events;
}
