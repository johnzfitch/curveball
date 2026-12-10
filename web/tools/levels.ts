import { BETA_LEVELS, ORIGINAL_LEVELS, type LevelRow, type SimConfig } from '../src/sim/config';

export interface Candidate { name: string; rows: LevelRow[]; extra?: Partial<SimConfig> }

/** Gemini's proposed ramp (odd levels as given in its table). */
const GEMINI: LevelRow[] = [
  [2.0, 17.0, 25.0], [2.93, 9.74, 15.19], [3.63, 6.71, 11.02], [4.16, 5.1, 8.82],
  [4.56, 4.13, 7.52], [4.86, 3.51, 6.69], [5.09, 3.08, 6.14], [5.26, 2.79, 5.76],
].map(([speed, skillFactor, curveAmount]) => ({ speed, skillFactor, curveAmount }));

const r2 = (x: number) => Math.round(x * 100) / 100;

/** Rows 1-6 are the original's. Rows 7..n are made from three levers eased
 *  from level 6's values to the given end values:
 *  pace v (linear), bend c*v^2 (held), AI lag s*v (geometric). */
function ramp(n: number, vEnd: number, lagEnd: number, bend: number, enemyC: (v: number, c: number) => number | undefined): LevelRow[] {
  const rows = ORIGINAL_LEVELS.slice(0, 6).map((r) => ({ ...r }));
  const v0 = 3.66, lag0 = 18.3;
  for (let L = 7; L <= n; L++) {
    const t = (L - 6) / (n - 6);
    const v = v0 + (vEnd - v0) * t;
    const lag = lag0 * Math.pow(lagEnd / lag0, t);
    const c = bend / (v * v);
    const ec = enemyC(v, c);
    rows.push({ speed: r2(v), skillFactor: r2(lag / v), curveAmount: r2(c), ...(ec === undefined ? {} : { enemyCurveAmount: r2(ec) }) });
  }
  return rows;
}

export const CANDIDATES: Candidate[] = [
  { name: 'Original (10 levels)', rows: ORIGINAL_LEVELS },
  { name: 'Beta table as shipped (candidate E, literals in config.ts)', rows: BETA_LEVELS },
  { name: "Gemini's ramp: its levels 1,3,5,...,15", rows: GEMINI },
  { name: 'A: 12 levels, v->4.6, lag->13, opponent curve as original rule', rows: ramp(12, 4.6, 13, 165, () => undefined) },
  { name: 'B: same, opponent curve divisor fixed at 10', rows: ramp(12, 4.6, 13, 165, () => 10) },
  { name: 'C: v->4.6, lag->14.5, opponent divisor 10', rows: ramp(12, 4.6, 14.5, 165, () => 10) },
  { name: 'E: v->4.66, lag->12, opponent divisor 10 (shipped)', rows: ramp(12, 4.66, 12, 165, () => 10) },
  { name: 'D: v->5.0, lag->14.5, opponent divisor 10', rows: ramp(12, 5.0, 14.5, 165, () => 10) },
];
