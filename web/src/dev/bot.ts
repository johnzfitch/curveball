// A deterministic stand-in for the player, for the development harness.

import type { Input, State } from '../sim/sim';

export type BotMode = 'play' | 'wait' | 'dodge';

/** One tick of input.
 *  play:  follow the ball with a slow weave, so returns carry some curve.
 *  wait:  sit on the ball without serving.
 *  dodge: serve, then get out of the ball's way. */
export function botInput(s: State, mode: BotMode = 'play'): Input {
  const c = s.cfg;
  const b = s.ball;
  if (!b) return { x: (c.left + c.right) / 2, y: (c.top + c.bottom) / 2, serve: false };
  const waiting = b.speedZ === 0 && !b.stopped;
  if (mode === 'dodge' && !waiting) {
    return { x: b.x < (c.left + c.right) / 2 ? c.right : c.left, y: b.y < (c.top + c.bottom) / 2 ? c.bottom : c.top, serve: false };
  }
  return {
    x: b.x + 12 * Math.sin(s.tick * 0.31),
    y: b.y + 8 * Math.cos(s.tick * 0.23),
    serve: waiting && mode !== 'wait',
  };
}
