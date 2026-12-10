// Find each level's opponent lag for a target opponent miss rate at swipe 16:
//   npx vite-node tools/solve.ts
// Speed and bend stay as given; only skillFactor moves. 1,000,000 ticks per
// evaluation, bisection on lag (skillFactor x speed).
import { BETA_LEVELS, type LevelRow } from '../src/sim/config';
import { run } from './difficulty';

const TARGETS: Record<number, number> = { 9: 13.5, 10: 7.5, 11: 4.5, 12: 2 };
const T = 1_000_000;
const r2 = (x: number) => Math.round(x * 100) / 100;

for (const [lv, target] of Object.entries(TARGETS)) {
  const base = BETA_LEVELS[Number(lv) - 1];
  const rate = (skill: number) => {
    const row: LevelRow = { ...base, skillFactor: skill };
    const r = run([row], 1, 16, T);
    return (100 * r.enemyMiss) / r.contacts;
  };
  let lo = 10 / base.speed, hi = 19 / base.speed; // tighter .. looser
  for (let i = 0; i < 9; i++) {
    const mid = (lo + hi) / 2;
    if (rate(mid) < target) lo = mid; else hi = mid;
  }
  const skill = r2((lo + hi) / 2);
  const near = [skill - 0.02, skill - 0.01, skill, skill + 0.01, skill + 0.02].map((k) => `${r2(k)}: ${rate(r2(k)).toFixed(2)}%`);
  console.log(`level ${lv} target ${target}%  speed ${base.speed}  skillFactor ${skill}  lag ${(skill * base.speed).toFixed(2)}   nearby -> ${near.join('  ')}`);
}
