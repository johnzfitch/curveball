// Dust shaken off the ball when it is struck. A few dozen motes leave its
// surface with part of its speed, slow in the air, drift, and are seen only
// where the ball's own light reaches them: dust in a sunbeam, not sparks.
// They are stepped here on the CPU from the Views the renderer is given,
// and the sim never hears of them.

import { centreX, centreY } from '../../sim/sim';
import type { View } from '../../view';
import type { Effects } from './effects';

export const MAX_MOTES = 2048;
/** Floats per mote sent to the GPU: x, y (from the court centre), depth,
 *  radius in stage units, then its colour and its shape (0 dot, 1 disc). */
export const MOTE_FLOATS = 8;

const KZ = 4;            // depth stretch of lighting space, as in common.wgsl
const BALL_R = 15;       // the ball's radius, stage units
const DEPTH = 75;
const DRAG_TICKS = 26;   // time for the air to take 63% of a mote's speed
const PUFF = 1.1;        // speed a mote is thrown outward with, stage units per tick
const SWIRL = 0.02;      // strength of the air's slow stirring, units per tick squared
const BALL = [0.3, 1, 0.1];
const RED = [1, 0.1, 0.08];
const GOLD = [1, 0.72, 0.3];
const PALE = [0.85, 0.85, 0.8];

/** A soft pastel of hue h (0..1). */
function pastel(h: number): number[] {
  return [0, 1, 2].map((k) => 0.55 + 0.45 * Math.cos(6.283 * (h - k / 3)));
}

const ease = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

export class Dust {
  /** What the GPU draws: MOTE_FLOATS per lit mote. */
  readonly out: Float32Array<ArrayBuffer> = new Float32Array(MAX_MOTES * MOTE_FLOATS);
  // x, y, z, vx, vy, vz, age, life, radius, phase
  private p = new Float32Array(MAX_MOTES * 10);
  private n = 0;
  /** Motes lit on the last update, for the development harness. */
  lit = 0;
  private last = -1;
  private impacts = 0;
  private pending = 0;
  private seed = 1;

  private rand(): number {
    // mulberry32: the same rally always sheds the same dust
    let t = (this.seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  private clear(v: View): void {
    this.n = 0;
    this.pending = 0;
    this.impacts = v.impacts;
    this.seed = 1;
  }

  private shed(v: View, e: Effects, bx: number, by: number): void {
    if (this.n >= MAX_MOTES) return;
    // a point on the ball's surface
    const u = this.rand() * 2 - 1;
    const a = this.rand() * Math.PI * 2;
    const h = Math.sqrt(1 - u * u);
    const dx = h * Math.cos(a);
    const dy = h * Math.sin(a);
    const dz = u;
    const carry = e.dustCarry * (0.45 + 0.55 * this.rand());
    const puff = PUFF * (0.3 + this.rand());
    this.p.set(
      [
        bx + dx * BALL_R, by + dy * BALL_R, Math.max(v.ballZ, 0) + (dz * BALL_R) / KZ,
        v.ballVel[0] * carry + dx * puff, v.ballVel[1] * carry + dy * puff, v.ballVel[2] * carry + (dz * puff) / KZ,
        0, 50 + 60 * this.rand(), 0.4 + 0.45 * this.rand(), this.rand() * 6.283,
      ],
      this.n++ * 10,
    );
  }

  /** Move the dust on to this view's moment and light it. Returns how many
   *  motes `out` now holds. */
  update(v: View, e: Effects): number {
    const dt = v.simTime - this.last;
    if (this.last < 0 || dt < 0 || dt > 4 || v.impacts < this.impacts) this.clear(v);
    this.last = v.simTime;
    const step = Math.min(Math.max(dt, 0), 4);
    const hw = (v.cfg.right - v.cfg.left) / 2;
    const hh = (v.cfg.bottom - v.cfg.top) / 2;
    const bx = v.ballX - centreX(v.cfg);
    const by = v.ballY - centreY(v.cfg);
    const p = this.p;

    // An impact shakes the dust loose over the next two ticks, not all at once.
    if (v.impacts > this.impacts) {
      if (v.ball && !v.ballStopped) this.pending += e.dustAmount * v.impactPower;
      this.impacts = v.impacts;
    }
    if (this.pending > 0 && v.ball && step > 0) {
      const now = Math.min(this.pending, Math.max(1, (e.dustAmount * step) / 2));
      for (let i = 0; i < Math.floor(now + this.rand()); i++) this.shed(v, e, bx, by);
      this.pending -= now;
    }

    // drag, a slow stirring of the air, and age
    const keep = Math.exp(-step / DRAG_TICKS);
    let w = 0;
    for (let i = 0; i < this.n; i++) {
      const o = i * 10;
      const age = p[o + 6] + step;
      if (age >= p[o + 7] || p[o + 2] < -2) continue;
      const ph = p[o + 9];
      const t = v.simTime * 0.05;
      p[o + 3] = p[o + 3] * keep + SWIRL * step * Math.sin(p[o + 1] * 0.06 + t + ph);
      p[o + 4] = p[o + 4] * keep + SWIRL * step * Math.sin(p[o] * 0.05 - t * 1.3 + ph * 1.7);
      p[o + 5] = p[o + 5] * keep + (SWIRL / KZ) * step * Math.sin(p[o] * 0.04 + p[o + 1] * 0.03 + t * 0.7 + ph);
      let x = p[o] + p[o + 3] * step;
      let y = p[o + 1] + p[o + 4] * step;
      let z = p[o + 2] + p[o + 5] * step;
      // the walls turn a mote back, gently
      if (Math.abs(x) > hw - 1) { x = Math.sign(x) * (hw - 1); p[o + 3] *= -0.3; }
      if (Math.abs(y) > hh - 1) { y = Math.sign(y) * (hh - 1); p[o + 4] *= -0.3; }
      if (z > DEPTH - 0.5) { z = DEPTH - 0.5; p[o + 5] *= -0.3; }
      if (w !== i) p.copyWithin(w * 10, o, o + 10);
      const q = w++ * 10;
      p[q] = x;
      p[q + 1] = y;
      p[q + 2] = z;
      p[q + 6] = age;
    }
    this.n = w;

    // Light: only the ball shows them, as it is now, with no memory of where it was.
    const power = v.ball ? e.dust * v.ballPower * v.ballFade : 0;
    if (power <= 0) return 0;
    const ballCol = BALL.map((c, k) => c + (RED[k] - c) * v.ballStop);
    const fixed = e.dustColor === 1 ? GOLD : e.dustColor === 2 ? PALE : ballCol;
    const bz = Math.max(v.ballZ, 0);
    const reach2 = e.dustReach * e.dustReach;
    let m = 0;
    for (let i = 0; i < this.n; i++) {
      const o = i * 10;
      const dx = p[o] - bx;
      const dy = p[o + 1] - by;
      const dz = (p[o + 2] - bz) * KZ;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= reach2) continue;
      const edge = 1 - d2 / reach2;
      const lit = (edge * edge) / (1 + d2 / (reach2 * 0.12));
      const life = ease(p[o + 6] / 4) * ease((p[o + 7] - p[o + 6]) / 25);
      const g = power * lit * life;
      if (g < 0.003) continue;
      const col = e.dustColor === 3 ? pastel(p[o + 9] / 6.283) : fixed;
      // a disc spreads its light over more pixels, so each is dimmer
      const size = p[o + 8] * e.dustSize * (e.dustShape === 1 ? 2.4 : 1);
      this.out.set([p[o], p[o + 1], p[o + 2], size, col[0] * g, col[1] * g, col[2] * g, e.dustShape], m++ * MOTE_FLOATS);
    }
    this.lit = m;
    return m;
  }
}
