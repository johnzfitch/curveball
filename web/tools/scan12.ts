// Level-12 tuning scan: npx vite-node tools/scan12.ts
// Target (author, 2026-12-09): "original level 9, if it were beatable 5% of
// the time". Anchors from the author: original 8 is barely possible, 9 is not.
import { ORIGINAL_LEVELS, type LevelRow } from '../src/sim/config';
import { run } from './difficulty';

const T = 1_000_000;
const show = (name: string, rows: LevelRow[], level: number) => {
  const a = run(rows, level, 16, T), b = run(rows, level, 24, T);
  const p = (r: typeof a) => ((100 * r.enemyMiss) / r.contacts).toFixed(2).padStart(5) + '%';
  console.log(name.padEnd(34), 'opp miss @16', p(a), ' @24', p(b), ' opp curve', a.enemyCurve.toFixed(2), ' bot miss @24', ((100 * b.playerMiss) / (b.playerMiss + b.contacts)).toFixed(1) + '%');
};
for (const L of [7, 8, 9]) show(`original level ${L}`, ORIGINAL_LEVELS, L);
const v = 4.66;
for (const bend of [165, 190]) for (const lag of [10, 10.5, 11, 11.5, 12, 12.5, 13]) {
  const row: LevelRow = { speed: v, skillFactor: lag / v, curveAmount: bend / (v * v), enemyCurveAmount: 10 };
  show(`v 4.66 bend ${bend} lag ${lag} (s ${(lag / v).toFixed(2)})`, [row], 1);
}
