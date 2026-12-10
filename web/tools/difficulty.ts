// Difficulty measurements on the real sim. Run: npx vite-node tools/difficulty.ts
//
// One bot plays every level row. It is not a human: it tracks the ball
// perfectly and only its swipe speed varies. Its numbers compare rows with
// each other; they are not win chances for a person.
//
// The bot: while the ball comes toward it, it predicts where the ball will
// cross the front plane and sweeps the paddle through that point at a set
// speed (px per tick, varied +/-30% per contact) in a random direction (seeded,
// so runs repeat). It serves the same way.

import { ORIGINAL, type LevelRow, type SimConfig } from '../src/sim/config';
import { createGame, step, type Ball, type Input, type State } from '../src/sim/sim';
import { CANDIDATES } from './levels';

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const LEAD = 5;

/** Where the ball will be when it reaches the player, and in how many ticks. */
function predict(b: Ball, c: SimConfig): { x: number; y: number; n: number } {
  let { x, y, z, speedX, speedY, curveX, curveY } = b;
  const r = c.ballSize / 2;
  let n = 0;
  while (z >= 0 && n < 400) {
    speedX += curveX; speedY += curveY; z += b.speedZ; x += speedX; y -= speedY;
    if (curveX !== 0) curveX /= c.curveDecay;
    if (curveY !== 0) curveY /= c.curveDecay;
    if (y - r < c.top) { y = c.top + r; curveY /= c.wallCurveDamp; speedY = -speedY; }
    else if (y + r > c.bottom) { y = c.bottom - r; curveY /= c.wallCurveDamp; speedY = -speedY; }
    if (x - r < c.left) { x = c.left + r; curveX /= c.wallCurveDamp; speedX = -speedX; }
    else if (x + r > c.right) { x = c.right - r; curveX /= c.wallCurveDamp; speedX = -speedX; }
    n++;
  }
  return { x, y, n };
}

export interface Result {
  contacts: number; enemyMiss: number; playerMiss: number; enemyHits: number;
  flightTicks: number; enemyCurve: number; curveBonus: number; superBonus: number;
}

export function run(rows: LevelRow[], level: number, swipe: number, ticks = 200000, extra: Partial<SimConfig> = {}): Result {
  const cfg: SimConfig = { ...ORIGINAL, ...extra, levels: rows, playerLives: 1e9 };
  const s: State = createGame(cfg, level);
  const r: Result = { contacts: 0, enemyMiss: 0, playerMiss: 0, enemyHits: 0, flightTicks: 0, enemyCurve: 0, curveBonus: 0, superBonus: 0 };
  const rand = rng(12345 + level * 101 + swipe * 7);
  let d: [number, number] = [1, 0];
  let sw = swipe;
  const pick = () => { const a = rand() * Math.PI * 2; d = [Math.cos(a), Math.sin(a)]; sw = swipe * (0.7 + 0.6 * rand()); };
  pick();
  let flights = 0;
  let launchTick = 0;
  for (let i = 0; i < ticks; i++) {
    const b = s.ball;
    const cx = (cfg.left + cfg.right) / 2, cy = (cfg.top + cfg.bottom) / 2;
    let inp: Input = { x: cx, y: cy, serve: false };
    if (b && !b.stopped) {
      if (b.speedZ === 0) {
        // wind up for six ticks, sweep through the ball, serve mid-sweep
        const ph = s.tick % 12;
        const n = 8 - ph;
        inp = ph < 6 ? { x: b.x - d[0] * sw * 2.5, y: b.y - d[1] * sw * 2.5, serve: false }
                     : { x: b.x + d[0] * sw * (0.5 - n), y: b.y + d[1] * sw * (0.5 - n), serve: ph === 8 };
      } else if (b.speedZ < 0) {
        const p = predict(b, cfg);
        const n = Math.min(p.n, LEAD);
        inp = { x: p.x + d[0] * sw * (0.5 - n), y: p.y + d[1] * sw * (0.5 - n), serve: false };
      } else {
        inp = { x: b.x - d[0] * sw * LEAD, y: b.y - d[1] * sw * LEAD, serve: false };
      }
    }
    for (const e of step(s, inp)) {
      switch (e.type) {
        case 'serve': case 'playerHit': r.contacts++; pick(); launchTick = s.tick; break;
        case 'enemyHit':
          r.enemyHits++; flights++; r.flightTicks += s.tick - launchTick;
          if (s.ball) r.enemyCurve += Math.hypot(s.ball.curveX, s.ball.curveY);
          break;
        case 'miss': if (e.who === 'enemy') r.enemyMiss++; else r.playerMiss++; break;
        case 'bonus': if (e.text.startsWith('Super')) r.superBonus++; else if (e.text.startsWith('Curve')) r.curveBonus++; break;
        case 'levelClear': s.level = level; break;
      }
    }
  }
  r.flightTicks /= Math.max(1, flights);
  r.enemyCurve /= Math.max(1, r.enemyHits);
  return r;
}

const pct = (a: number, b: number) => (b ? ((100 * a) / b).toFixed(1) : '-').padStart(5) + '%';
const SWIPES = [0, 4, 8, 16];

function table(name: string, rows: LevelRow[], extra: Partial<SimConfig> = {}): void {
  console.log(`\n## ${name}`);
  console.log('lvl  speed  skill  curve | c*v^2   s*v | flight | opp. miss per contact, swipe 0/4/8/16 | botmiss@8 | opp curve, bend px | swipe-8 bend px | curve/super bonus per contact @8');
  rows.forEach((row, i) => {
    const res = SWIPES.map((sw) => run(rows, i + 1, sw, 200000, extra));
    const r8 = res[2];
    const N = r8.flightTicks;
    const bend = (curve: number) => (curve * N * N) / 2;
    console.log(
      `${String(i + 1).padStart(3)}  ${row.speed.toFixed(2).padStart(5)}  ${row.skillFactor.toFixed(2).padStart(5)}  ${row.curveAmount.toFixed(2).padStart(5)} | ` +
      `${(row.curveAmount * row.speed ** 2).toFixed(0).padStart(5)} ${(row.skillFactor * row.speed).toFixed(1).padStart(5)} | ${N.toFixed(1).padStart(5)}  | ` +
      res.map((r) => pct(r.enemyMiss, r.contacts)).join(' ') + '         | ' +
      pct(r8.playerMiss, r8.playerMiss + r8.contacts) + '    | ' +
      `${r8.enemyCurve.toFixed(2).padStart(5)}  ${bend(r8.enemyCurve).toFixed(0).padStart(5)}       | ${bend(8 / row.curveAmount).toFixed(0).padStart(5)}           | ` +
      `${pct(r8.curveBonus, r8.contacts)} ${pct(r8.superBonus, r8.contacts)}`,
    );
  });
}

for (const c of CANDIDATES) table(c.name, c.rows, c.extra);
