// What a renderer needs for one drawn frame: sim state reduced to positions,
// interpolated between the last two ticks. Renderers never touch the sim.

import type { State, Zone } from './sim/sim';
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

/** A hit's bending wave in a paddle: where it struck (paddle units from the
 *  paddle's centre), how long ago in seconds, and how hard (0..1). */
export interface Ripple {
  x: number;
  y: number;
  age: number;
  strength: number;
}

export interface View extends Snapshot {
  cfg: SimConfig;
  playerFlash: Flash;
  enemyFlash: Flash;
  playerRipple: Ripple;
  enemyRipple: Ripple;
  /** How pronounced the paddle flex is: 0 = off, 1 = as designed. */
  flex: number;
  /** 0 while the ball waits to be served, rising to 1 just after the serve:
   *  the first hit powers the ball up. */
  ballPower: number;
  /** 1 at the moment of the serve, decaying to 0: a brief surge. */
  ballSurge: number;
  /** Seconds since start, for renderers that animate. */
  time: number;
}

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
