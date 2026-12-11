// Bounce light, reference version: a pure function from a View to a light
// map. Light that the ball and the paddles put on the walls is spread once
// more round the court, and the neon rings and edges add their own steady
// glow. Nothing here remembers the last frame, so nothing can trail the ball.
//
// The map has five layers of LW x LH texels: left wall, right wall, top,
// bottom (u runs down the tunnel), then the back wall (u across, v down).
// scene.wgsl looks it up with one fetch per wall pixel. A compute shader is
// meant to take this over; this file stays as what it is checked against.

import { centreX, centreY } from '../../sim/sim';
import type { View } from '../../view';

export const LAYERS = 5;
export const LW = 32;
export const LH = 24;
export const MAP_FLOATS = LAYERS * LW * LH * 4;

// As in common.wgsl and scene.wgsl.
const DEPTH = 75;
const KZ = 4;
const ZD = DEPTH * KZ;
const GREEN = [0, 1, 0.4];
const GREEN_FAR = [0, 0.33, 0.13];
const BLUE = [0.12, 0.25, 1];
const RED = [1, 0.1, 0.08];
const BALL = [0.3, 1, 0.1];

/** Sources are gathered on a coarser grid than the map itself. */
const SW = 16;
const SH = 12;
/** How strongly the neon lines light the walls, against the ball's light. */
const RING_EMIT = 0.3;

/** x, y, z, nx, ny, nz, area for each patch of a w x h grid on every layer. */
function patches(w: number, h: number, hw: number, hh: number): Float32Array {
  const p = new Float32Array(LAYERS * w * h * 7);
  let i = 0;
  for (let layer = 0; layer < LAYERS; layer++) {
    for (let vi = 0; vi < h; vi++) {
      for (let ui = 0; ui < w; ui++) {
        const u = (ui + 0.5) / w;
        const v = (vi + 0.5) / h;
        let q: number[];
        if (layer === 0) q = [-hw, (2 * v - 1) * hh, u * ZD, 1, 0, 0, (ZD / w) * ((2 * hh) / h)];
        else if (layer === 1) q = [hw, (2 * v - 1) * hh, u * ZD, -1, 0, 0, (ZD / w) * ((2 * hh) / h)];
        else if (layer === 2) q = [(2 * v - 1) * hw, -hh, u * ZD, 0, 1, 0, (ZD / w) * ((2 * hw) / h)];
        else if (layer === 3) q = [(2 * v - 1) * hw, hh, u * ZD, 0, -1, 0, (ZD / w) * ((2 * hw) / h)];
        else q = [(2 * u - 1) * hw, (2 * v - 1) * hh, ZD, 0, 0, -1, ((2 * hw) / w) * ((2 * hh) / h)];
        p.set(q, i);
        i += 7;
      }
    }
  }
  return p;
}

interface Court {
  hw: number;
  hh: number;
  recv: Float32Array;
  src: Float32Array;
  /** Form factor from each source patch to each map texel. */
  form: Float32Array;
  /** The neon lines' light, which never changes. */
  rings: Float32Array;
}

let court: Court | null = null;

function build(hw: number, hh: number): Court {
  const recv = patches(LW, LH, hw, hh);
  const src = patches(SW, SH, hw, hh);
  const R = recv.length / 7;
  const S = src.length / 7;
  const form = new Float32Array(R * S);
  for (let r = 0; r < R; r++) {
    const a = r * 7;
    for (let s = 0; s < S; s++) {
      const b = s * 7;
      const dx = src[b] - recv[a];
      const dy = src[b + 1] - recv[a + 1];
      const dz = src[b + 2] - recv[a + 2];
      const d2 = dx * dx + dy * dy + dz * dz;
      const ca = recv[a + 3] * dx + recv[a + 4] * dy + recv[a + 5] * dz;
      const cb = -(src[b + 3] * dx + src[b + 4] * dy + src[b + 5] * dz);
      // the patch's own size keeps the term finite where two walls meet
      form[r * S + s] = ca > 0 && cb > 0 ? (ca * cb * src[b + 6]) / (Math.PI * d2 * d2 + src[b + 6] * d2) : 0;
    }
  }

  // The nine rings and the four long edges, as rows of small lamps.
  const lamps: number[] = [];
  const mix = (k: number) => GREEN.map((g, c) => g + (GREEN_FAR[c] - g) * k);
  for (let k = 0; k <= 8; k++) {
    const col = mix(k / 8);
    const z = (k / 8) * ZD;
    const n = 24;
    for (let i = 0; i < n; i++) {
      const f = ((i + 0.5) / n) * 2 - 1;
      lamps.push(f * hw, -hh, z, ...col, (2 * hw) / n, f * hw, hh, z, ...col, (2 * hw) / n);
      lamps.push(-hw, f * hh, z, ...col, (2 * hh) / n, hw, f * hh, z, ...col, (2 * hh) / n);
    }
  }
  for (let i = 0; i < 48; i++) {
    const f = (i + 0.5) / 48;
    const col = mix(f);
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) lamps.push(sx * hw, sy * hh, f * ZD, ...col, ZD / 48);
  }
  const rings = new Float32Array(R * 3);
  for (let r = 0; r < R; r++) {
    const a = r * 7;
    for (let l = 0; l < lamps.length; l += 7) {
      const dx = lamps[l] - recv[a];
      const dy = lamps[l + 1] - recv[a + 1];
      const dz = lamps[l + 2] - recv[a + 2];
      const d2 = dx * dx + dy * dy + dz * dz;
      const ca = recv[a + 3] * dx + recv[a + 4] * dy + recv[a + 5] * dz;
      if (ca <= 0) continue;
      const w = (RING_EMIT * (ca / Math.sqrt(d2)) * lamps[l + 6]) / (d2 + 400);
      rings[r * 3] += lamps[l + 3] * w;
      rings[r * 3 + 1] += lamps[l + 4] * w;
      rings[r * 3 + 2] += lamps[l + 5] * w;
    }
  }
  return { hw, hh, recv, src, form, rings };
}

/** The lamps of a view: position, colour, falloff. The same three lights
 *  scene.wgsl puts on the walls, without the hit flash and the serve surge:
 *  a flash spread round the whole tunnel would be a sudden event. */
function lamps(v: View): number[][] {
  const cx = centreX(v.cfg);
  const cy = centreY(v.cfg);
  const out: number[][] = [];
  if (v.ball && v.ballFade > 0) {
    const g = 1.75 * v.ballPower * v.ballFade;
    const col = BALL.map((c, i) => (c + (RED[i] - c) * v.ballStop) * g);
    out.push([v.ballX - cx, v.ballY - cy, Math.max(v.ballZ, 0) * KZ, ...col, 2200]);
  }
  if (v.playerX > -500) out.push([v.playerX - cx, v.playerY - cy, -12, ...BLUE.map((c) => c * 1.2), 1500]);
  if (v.enemy) out.push([v.enemyX - cx, v.enemyY - cy, ZD - 12, ...RED.map((c) => c * 1.2), 1500]);
  return out;
}

/** Direct light on each patch of `p` (as scene.wgsl computes it), rgb. */
function direct(p: Float32Array, ls: number[][], out: Float32Array): void {
  out.fill(0);
  for (let i = 0, o = 0; i < p.length; i += 7, o += 3) {
    for (const l of ls) {
      const dx = l[0] - p[i];
      const dy = l[1] - p[i + 1];
      const dz = l[2] - p[i + 2];
      const d2 = dx * dx + dy * dy + dz * dz;
      const ndl = Math.max((p[i + 3] * dx + p[i + 4] * dy + p[i + 5] * dz) / Math.sqrt(d2 + 1e-3), 0);
      const w = ndl / (1 + d2 / l[6]);
      out[o] += l[3] * w;
      out[o + 1] += l[4] * w;
      out[o + 2] += l[5] * w;
    }
  }
}

let srcLight = new Float32Array(0);

/** Fill `out` (MAP_FLOATS, rgba) with the bounce light of a view. */
export function bounceMap(v: View, out: Float32Array): void {
  const hw = (v.cfg.right - v.cfg.left) / 2;
  const hh = (v.cfg.bottom - v.cfg.top) / 2;
  if (!court || court.hw !== hw || court.hh !== hh) court = build(hw, hh);
  const { recv, src, form, rings } = court;
  const R = recv.length / 7;
  const S = src.length / 7;
  if (srcLight.length !== S * 3) srcLight = new Float32Array(S * 3);
  direct(src, lamps(v), srcLight);
  for (let r = 0; r < R; r++) {
    let x = rings[r * 3];
    let y = rings[r * 3 + 1];
    let z = rings[r * 3 + 2];
    const row = r * S;
    for (let s = 0; s < S; s++) {
      const f = form[row + s];
      if (f === 0) continue;
      x += srcLight[s * 3] * f;
      y += srcLight[s * 3 + 1] * f;
      z += srcLight[s * 3 + 2] * f;
    }
    out[r * 4] = x;
    out[r * 4 + 1] = y;
    out[r * 4 + 2] = z;
    out[r * 4 + 3] = 1;
  }
}

/** The brightest wall value (linear, after albedo) with bounce at `strength`:
 *  it has to stay under the bloom's knee. */
export function wallPeak(v: View, strength: number): number {
  const map = new Float32Array(MAP_FLOATS);
  bounceMap(v, map);
  const c = court!;
  const d = new Float32Array((c.recv.length / 7) * 3);
  direct(c.recv, lamps(v), d);
  const albedo = [0.035, 0.05, 0.055];
  let peak = 0;
  for (let r = 0; r < c.recv.length / 7; r++) {
    for (let k = 0; k < 3; k++) peak = Math.max(peak, albedo[k] * (d[r * 3 + k] + strength * map[r * 4 + k]));
  }
  return peak;
}

const f32 = new Float32Array(1);
const u32 = new Uint32Array(f32.buffer);

/** Float to half float, for an rgba16float texture. Values here are small and positive. */
export function toHalf(src: Float32Array, out: Uint16Array): void {
  for (let i = 0; i < src.length; i++) {
    f32[0] = src[i];
    const x = u32[0];
    const e = ((x >> 23) & 0xff) - 112;
    out[i] = e <= 0 ? 0 : e >= 31 ? 0x7bff : (e << 10) | ((x >> 13) & 0x3ff);
  }
}
