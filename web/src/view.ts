// What a renderer needs for one drawn frame: sim state reduced to positions,
// interpolated between the last two ticks. Renderers never touch the sim.

import type { SimEvent, State, Zone } from './sim/sim';
import type { SimConfig } from './sim/config';

export interface Snapshot {
  playerX: number;
  playerY: number;
  enemy: boolean;
  enemyX: number;
  enemyY: number;
  ball: boolean;
  ballX: number;
  ballY: number;
  ballZ: number;
  ballStopped: boolean;
}

export function snapshot(s: State): Snapshot {
  return {
    playerX: s.player.x,
    playerY: s.player.y,
    enemy: s.enemy !== null,
    enemyX: s.enemy ? s.enemy.x : 0,
    enemyY: s.enemy ? s.enemy.y : 0,
    ball: s.ball !== null,
    ballX: s.ball ? s.ball.x : 0,
    ballY: s.ball ? s.ball.y : 0,
    ballZ: s.ball ? s.ball.z : 0,
    ballStopped: s.ball ? s.ball.stopped : false,
  };
}

/** A paddle's hit flash: which zone, and how many ticks ago (fractional). */
export interface Flash {
  zone: Zone | null;
  age: number;
}

export interface View extends Snapshot {
  cfg: SimConfig;
  playerFlash: Flash;
  enemyFlash: Flash;
  /** 0 while the ball waits to be served, rising to 1 just after the serve:
   *  the first hit powers the ball up. */
  ballPower: number;
  /** 1 at the moment of the serve, decaying to 0: a brief surge. */
  ballSurge: number;
  /** 0..1: the ball eases in when it appears and out before it is taken
   *  away, so its light never arrives or leaves in one frame. */
  ballFade: number;
  /** 0..1: how far a missed ball has turned to its stopped colour. */
  ballStop: number;
  /** Sim time in ticks, with the fraction of the tick being drawn. */
  simTime: number;
  /** The ball's velocity, stage units and depth units per tick. */
  ballVel: [number, number, number];
  /** How many times the ball has struck something (serve, paddle, wall),
   *  and how hard the last one was (1 a paddle, less for a wall). */
  impacts: number;
  impactPower: number;
  /** Seconds since start, for renderers that animate. */
  time: number;
}

/** How lit the ball is while it waits to be served (0 dark .. 1 full). */
export const BALL_IDLE_POWER = 0.75;

/** Ticks the ball takes to ease in or out, and to turn red after a miss. */
const FADE_TICKS = 4;
const STOP_TICKS = 3;
const ease = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Blend prev -> cur. Objects that just appeared are not blended (no streak
 *  from a stale position after a serve reset or level change). */
export function blend(prev: Snapshot, cur: Snapshot, t: number): Snapshot {
  const ballBlend = prev.ball && cur.ball;
  const enemyBlend = prev.enemy && cur.enemy;
  return {
    playerX: lerp(prev.playerX, cur.playerX, t),
    playerY: lerp(prev.playerY, cur.playerY, t),
    enemy: cur.enemy,
    enemyX: enemyBlend ? lerp(prev.enemyX, cur.enemyX, t) : cur.enemyX,
    enemyY: enemyBlend ? lerp(prev.enemyY, cur.enemyY, t) : cur.enemyY,
    ball: cur.ball,
    ballX: ballBlend ? lerp(prev.ballX, cur.ballX, t) : cur.ballX,
    ballY: ballBlend ? lerp(prev.ballY, cur.ballY, t) : cur.ballY,
    ballZ: ballBlend ? lerp(prev.ballZ, cur.ballZ, t) : cur.ballZ,
    ballStopped: cur.ballStopped,
  };
}

export interface Renderer {
  /** Canvas backing size changed. `scale` is device pixels per stage unit. */
  resize(widthPx: number, heightPx: number, scale: number): void;
  render(view: View): void;
}

export const STAGE_W = 350;
export const STAGE_H = 250;

/** Follows the sim's events and turns its state into Views: when the ball was
 *  powered up, and which paddle zone flashed when. The game loop and the
 *  development harness both build their Views here. */
export class ViewTracker {
  /** Tick of the serve that powered the current ball, or -1 while it waits. */
  powerTick = -1;
  spawnTick = -100;
  /** Tick of the miss that stopped the current ball, or -1. */
  missTick = -1;
  impacts = 0;
  impactPower = 0;
  playerFlash = { zone: null as Zone | null, tick: -100 };
  enemyFlash = { zone: null as Zone | null, tick: -100 };

  reset(): void {
    this.powerTick = -1;
    this.spawnTick = -100;
    this.missTick = -1;
    this.impacts = 0;
    this.playerFlash.zone = this.enemyFlash.zone = null;
  }

  on(e: SimEvent, tick: number): void {
    if (e.type === 'serve' || e.type === 'playerHit' || e.type === 'enemyHit' || e.type === 'wall') {
      this.impacts++;
      this.impactPower = e.type === 'wall' ? 0.35 : 1;
    }
    if (e.type === 'ballSpawn') {
      this.powerTick = -1;
      this.spawnTick = tick;
      this.missTick = -1;
    } else if (e.type === 'miss') this.missTick = tick;
    else if (e.type === 'serve' || e.type === 'playerHit') {
      if (e.type === 'serve' && this.powerTick < 0) this.powerTick = tick;
      this.playerFlash.zone = e.zone;
      this.playerFlash.tick = tick;
    } else if (e.type === 'enemyHit') {
      this.enemyFlash.zone = e.zone;
      this.enemyFlash.tick = tick;
    }
  }

  /** The View `a` of the way (0..1) from the previous tick to the current one. */
  view(s: State, prev: Snapshot, cur: Snapshot, a: number, time: number, interpolate = true): View {
    const snap = interpolate ? blend(prev, cur, a) : cur;
    const powerAge = this.powerTick < 0 ? -1 : s.tick - this.powerTick + a;
    const now = s.tick + a;
    const missAge = this.missTick < 0 ? -1 : now - this.missTick;
    const fadeIn = ease((now - this.spawnTick) / FADE_TICKS);
    const fadeOut = missAge < 0 ? 1 : ease((s.cfg.missAnimTicks - missAge) / FADE_TICKS);
    return {
      ...snap,
      cfg: s.cfg,
      time,
      simTime: now,
      ballVel: s.ball ? [s.ball.speedX, -s.ball.speedY, s.ball.speedZ] : [0, 0, 0],
      impacts: this.impacts,
      impactPower: this.impactPower,
      ballFade: snap.ball ? fadeIn * fadeOut : 0,
      ballStop: missAge < 0 ? 0 : ease(missAge / STOP_TICKS),
      ballPower: powerAge < 0 ? BALL_IDLE_POWER : Math.min(1, BALL_IDLE_POWER + (1 - BALL_IDLE_POWER) * (powerAge / 5)),
      // the surge swells over two ticks, as the paddle flash does, then dies away
      ballSurge: powerAge < 0 ? 0 : Math.min(1, powerAge / 2) * Math.exp(-powerAge / 5),
      playerFlash: { zone: this.playerFlash.zone, age: s.tick - this.playerFlash.tick + a },
      enemyFlash: { zone: this.enemyFlash.zone, age: s.tick - this.enemyFlash.tick + a },
    };
  }
}

/** The empty court behind the title screen. */
export function idleView(cfg: SimConfig, time: number): View {
  return {
    playerX: -1000, playerY: 0, enemy: false, enemyX: 0, enemyY: 0,
    ball: false, ballX: 0, ballY: 0, ballZ: 0, ballStopped: false,
    cfg, time, ballPower: 0, ballSurge: 0, ballFade: 0, ballStop: 0, simTime: 0, ballVel: [0, 0, 0], impacts: 0, impactPower: 0,
    playerFlash: { zone: null, age: 99 }, enemyFlash: { zone: null, age: 99 },
  };
}
