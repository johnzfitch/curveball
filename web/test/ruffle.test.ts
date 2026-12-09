// The sim against the original SWF running in Ruffle 0.8.0.
//
// The fixture is trace output from a copy of Curveball.swf with trace() calls
// injected at the top of each clip's enterFrame, and an automatic serve with
// curve (0.3, 0.2) on the ball's 9th frame. It covers one full flight out and
// back: four wall bounces, the enemy chasing, and the enemy's return with spin.

import { describe, expect, it } from 'vitest';
import { createGame, step } from '../src/sim/sim';
import trace from './fixtures/ruffle-trace.txt?raw';

const lines = trace.split('\n');
const ball: { z: number; x: number }[] = [];
const enemy: { x: number; y: number }[] = [];
for (const l of lines) {
  let m = /^EF ball .* z=(\S+) x=(\S+) stop=(\S*) /.exec(l);
  if (m && m[3] !== '1') ball.push({ z: +m[1], x: +m[2] });
  m = /^EF enemy .* x=(\S+) y=(\S+)/.exec(l);
  if (m) enemy.push({ x: +m[1], y: +m[2] });
}

describe('against the original in Ruffle', () => {
  it('ball and enemy match tick for tick over a full flight', () => {
    const s = createGame();
    const inp = { x: 0, y: 125.5, serve: false };
    while (!(s.ball && s.ball.hasTicked)) step(s, inp);
    for (let t = 1; t < 8; t++) step(s, inp);
    s.ball!.speedZ = s.ball!.speed;
    s.ball!.curveX = 0.3;
    s.ball!.curveY = 0.2;

    expect(ball.length).toBe(75);
    let walls = 0;
    let returns = 0;
    for (let i = 0; i < ball.length; i++) {
      // each trace line shows a clip at the start of its tick
      expect(s.enemy!.x).toBeCloseTo(enemy[i].x, 9);
      expect(s.enemy!.y).toBeCloseTo(enemy[i].y, 9);
      const ev = step(s, inp);
      walls += ev.filter((e) => e.type === 'wall').length;
      returns += ev.filter((e) => e.type === 'enemyHit').length;
      expect(s.ball!.z).toBeCloseTo(ball[i].z, 9);
      expect(s.ball!.x).toBeCloseTo(ball[i].x, 9);
    }
    expect(walls).toBe(4);
    expect(returns).toBe(1);
  });
});
