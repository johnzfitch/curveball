// Development harness (marker: curveball-dev-harness). Loaded only by a
// development build: frozen standard views, a bot, frame sequences rendered
// one sim step at a time, pixel measurements and the pass timings.
//
// Everything is on `window.__cb` for the tools in web/tools/visual, and on a
// small panel when the page is opened with `?harness`.

import { BETA_LEVELS, ORIGINAL, ORIGINAL_LEVELS, type SimConfig } from '../sim/config';
import { createGame, step, type SimEvent, type State } from '../sim/sim';
import { BALL_IDLE_POWER, ViewTracker, idleView, snapshot, type Snapshot, type View } from '../view';
import { botInput, type BotMode } from './bot';
import type { DevApi } from './hooks';
import { LAYERS, LH, LW, MAP_FLOATS, bounceMap, wallPeak } from '../render/gpu/bounce';
import type { Effects } from '../render/gpu/effects';
import { diff, edgeLuminance, flash, meanLuminance, readCanvas, readFloatTexture, sha256, toPng, type Diff, type FlashMeasure, type Pixels } from './readback';

type Levels = 'original' | 'new';

function config(levels: Levels, unlimitedLives: boolean): SimConfig {
  return { ...ORIGINAL, levels: levels === 'new' ? BETA_LEVELS : ORIGINAL_LEVELS, unlimitedLives, refillLivesEvery: levels === 'new' ? 4 : 0 };
}

/** A game the harness steps itself, apart from the one on screen. */
class Run {
  s: State;
  tracker = new ViewTracker();
  prev: Snapshot;
  cur: Snapshot;

  constructor(level = 1, levels: Levels = 'original', unlimitedLives = true) {
    this.s = createGame(config(levels, unlimitedLives), level);
    this.prev = this.cur = snapshot(this.s);
  }

  tick(mode: BotMode = 'play'): SimEvent[] {
    this.prev = this.cur;
    const events = step(this.s, botInput(this.s, mode));
    for (const e of events) this.tracker.on(e, this.s.tick);
    this.cur = snapshot(this.s);
    return events;
  }

  /** Tick until `done` says so. */
  until(done: (events: SimEvent[], s: State) => boolean, mode: BotMode = 'play'): this {
    for (let i = 0; i < 20000; i++) if (done(this.tick(mode), this.s)) return this;
    throw new Error('the bot never got there');
  }

  /** The view `a` of the way from the previous tick to this one. */
  view(a: number): View {
    return this.tracker.view(this.s, this.prev, this.cur, a, 0);
  }

  /** The view exactly on this tick. */
  still(): View {
    return this.tracker.view(this.s, this.cur, this.cur, 0, 0);
  }
}

const has = (events: SimEvent[], type: SimEvent['type'], who?: string): boolean =>
  events.some((e) => e.type === type && (who === undefined || (e as { who?: string }).who === who));
const outbound = (z: number) => (_: SimEvent[], s: State) => !!s.ball && s.ball.speedZ > 0 && s.ball.z >= z;

/** The standard views every look test is judged on. Each comes from real sim
 *  ticks played by the bot at level 1, so it is a frame the game can show. */
const STANDARD: Record<string, () => View> = {
  title: () => idleView(ORIGINAL, 0),
  waiting: () => {
    const r = new Run();
    for (let i = 0; i < 90; i++) r.tick('wait');
    return r.still();
  },
  serve: () => new Run().until((e) => has(e, 'serve')).still(),
  near: () => new Run().until(outbound(8)).still(),
  middle: () => new Run().until(outbound(37)).still(),
  far: () => new Run().until(outbound(66)).still(),
  playerHit: () => new Run().until((e) => has(e, 'playerHit')).still(),
  enemyHit: () => new Run().until((e) => has(e, 'enemyHit')).still(),
  miss: () => {
    const r = new Run().until((e) => has(e, 'miss', 'player'), 'dodge');
    for (let i = 0; i < 6; i++) r.tick('dodge');
    return r.still();
  },
  over: () => ({ ...new Run(1, 'original', false).until((e) => has(e, 'gameOver'), 'dodge').still(), playerX: -1000 }),
};

interface Capture {
  canvas: Pixels<Uint8ClampedArray>;
  scene: Pixels<Float32Array>;
}

export function install(api: DevApi): void {
  const hooks = api.hooks;
  const gpuCanvas = document.getElementById('stage-gpu') as HTMLCanvasElement;
  const ui = document.getElementById('ui')!;
  const views = new Map<string, View>();
  const captures = new Map<string, Capture>();

  const standard = (name: string): View => {
    let v = views.get(name);
    if (!v) {
      if (!STANDARD[name]) throw new Error(`no standard view called ${name}`);
      views.set(name, (v = STANDARD[name]()));
    }
    return v;
  };
  const need = () => {
    const g = api.gpu();
    if (!g || !api.onGpu()) throw new Error('the WebGPU renderer is not drawing');
    return g;
  };

  /** Show a standard view on screen in place of the game, or pass null to stop. */
  function freeze(name: string | null, extra: Partial<View> = {}): void {
    const v = name === null ? null : { ...standard(name), ...extra };
    hooks.view = v ? () => v : null;
    ui.style.visibility = v ? 'hidden' : '';
  }

  /** Render a view at a fixed size and keep its pixels under `key`. */
  async function capture(key: string, view: View | string, w = 1400, h = 1000): Promise<{ canvas: string; scene: string }> {
    const g = need();
    hooks.hold = true;
    g.resize(w, h, w / 350);
    g.render(typeof view === 'string' ? standard(view) : view);
    const canvas = readCanvas(gpuCanvas);
    const { device, scene: tex } = g.debug();
    const scene = await readFloatTexture(device, tex!);
    captures.set(key, { canvas, scene });
    return { canvas: await sha256(canvas.data), scene: await sha256(scene.data) };
  }

  /** Hashes of every standard view: equal hashes mean pixel-identical output. */
  async function fingerprint(w = 1400, h = 1000): Promise<Record<string, { canvas: string; scene: string }>> {
    const out: Record<string, { canvas: string; scene: string }> = {};
    for (const name of Object.keys(STANDARD)) out[name] = await capture(name, name, w, h);
    release();
    return out;
  }

  /** Hand the canvas back to the game loop. */
  function release(): void {
    hooks.hold = false;
    api.layout();
  }

  /** How two captures differ: the canvas in 8-bit steps, the scene in linear light. */
  function compare(a: string, b: string, rect?: number[]): { canvas: Diff; scene: Diff } {
    const ca = captures.get(a);
    const cb = captures.get(b);
    if (!ca || !cb) throw new Error('capture both first');
    return { canvas: diff(ca.canvas, cb.canvas, [0, 1, 4, 8], rect), scene: diff(ca.scene, cb.scene, [0, 0.001, 0.01, 0.1], rect) };
  }

  /** How big a flash each hit is: the canvas on the hit frame against the same
   *  frame with no flash and no serve surge. */
  async function flashes(w = 1400, h = 1000): Promise<Record<string, FlashMeasure>> {
    const out: Record<string, FlashMeasure> = {};
    for (const name of ['serve', 'playerHit', 'enemyHit']) {
      const v = standard(name);
      const quiet: View = { ...v, playerFlash: { zone: null, age: 99 }, enemyFlash: { zone: null, age: 99 }, ballSurge: 0, ballPower: name === 'serve' ? BALL_IDLE_POWER : v.ballPower };
      await capture(name + ':quiet', quiet, w, h);
      await capture(name, v, w, h);
      out[name] = flash(captures.get(name + ':quiet')!.canvas, captures.get(name)!.canvas);
    }
    release();
    return out;
  }

  /** A capture's canvas as a PNG data URL. */
  function png(key: string): string {
    const c = captures.get(key);
    if (!c) throw new Error('nothing captured under that name');
    return toPng(c.canvas);
  }

  /** Brightness along one row of a capture, x0..x1: the finished picture
   *  (0..255) and the scene before bloom and tone mapping (linear). */
  function line(key: string, y: number, x0: number, x1: number): { canvas: number[]; scene: number[] } {
    const c = captures.get(key);
    if (!c) throw new Error('nothing captured under that name');
    const lum = (d: ArrayLike<number>, i: number) => 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
    const out = { canvas: [] as number[], scene: [] as number[] };
    for (let x = x0; x < x1; x++) {
      const i = (y * c.canvas.w + x) * 4;
      out.canvas.push(Math.round(lum(c.canvas.data, i)));
      out.scene.push(Math.round(lum(c.scene.data, i) * 1000) / 1000);
    }
    return out;
  }

  /** The largest change of any colour channel (0..255) between two captures,
   *  inside a rectangle [x0, y0, x1, y1] and outside it. */
  function spill(a: string, b: string, rect: number[]): { inside: number; outside: number } {
    const ca = captures.get(a);
    const cb2 = captures.get(b);
    if (!ca || !cb2) throw new Error('nothing captured under that name');
    const out = { inside: 0, outside: 0 };
    const { w, h, data } = ca.canvas;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const d = Math.max(Math.abs(data[i] - cb2.canvas.data[i]), Math.abs(data[i + 1] - cb2.canvas.data[i + 1]), Math.abs(data[i + 2] - cb2.canvas.data[i + 2]));
        if (x >= rect[0] && x < rect[2] && y >= rect[1] && y < rect[3]) out.inside = Math.max(out.inside, d);
        else out.outside = Math.max(out.outside, d);
      }
    return out;
  }

  // --- frame sequences, one sim step at a time --------------------------------

  let seq: { run: Run; left: number; sub: number; k: number; w: number; h: number } | null = null;

  /** Begin a bot rally to be rendered frame by frame. `sub` frames are drawn
   *  per 30 Hz tick: 2 gives a 60 fps film. The level banner is skipped. */
  function seqStart(o: { level?: number; levels?: Levels; ticks?: number; sub?: number; w?: number; h?: number } = {}): number {
    need();
    const run = new Run(o.level ?? 1, o.levels ?? 'original');
    run.until((_, s) => s.ball !== null);
    seq = { run, left: o.ticks ?? 300, sub: o.sub ?? 2, k: 0, w: o.w ?? 1400, h: o.h ?? 1000 };
    hooks.hold = true;
    return seq.left * seq.sub;
  }

  /** Render the next frame of the sequence and return its pixels, or null at the end. */
  function seqFrame(): Pixels<Uint8ClampedArray> | null {
    if (!seq) return null;
    if (seq.k === 0) {
      if (seq.left-- <= 0) {
        seq = null;
        release();
        return null;
      }
      seq.run.tick();
    }
    const g = need();
    if (gpuCanvas.width !== seq.w || gpuCanvas.height !== seq.h) g.resize(seq.w, seq.h, seq.w / 350);
    g.render(seq.run.view(seq.k / seq.sub));
    seq.k = (seq.k + 1) % seq.sub;
    return readCanvas(gpuCanvas);
  }

  /** The next frame as a PNG data URL, for the tool that writes the film. */
  async function seqNext(): Promise<string | null> {
    const f = seqFrame();
    if (!f) return null;
    // Let the GPU finish before the next frame is asked for.
    await need().debug().device.queue.onSubmittedWorkDone();
    return toPng(f);
  }

  /** The picture's mean luminance on every frame of a bot rally, with what
   *  happened on each tick: how the whole screen's brightness moves in time.
   *  `quiet` removes the hit flashes and the serve surge, to see what is left.
   *  From tick `dodgeFrom` to `dodgeTo` the bot gets out of the way, to trace a miss. */
  function trace(o: { level?: number; levels?: Levels; ticks?: number; sub?: number; w?: number; h?: number; quiet?: boolean; dodgeFrom?: number; dodgeTo?: number } = {}): { luma: number[]; edge: number[]; events: Record<number, string>; z: number[]; motes: number[] } {
    const g = need();
    const run = new Run(o.level ?? 1, o.levels ?? 'original');
    run.until((_, s) => s.ball !== null);
    const sub = o.sub ?? 2;
    const w = o.w ?? 700;
    const h = o.h ?? 500;
    hooks.hold = true;
    g.resize(w, h, w / 350);
    const luma: number[] = [];
    const edge: number[] = [];
    const motes: number[] = [];
    const z: number[] = [];
    const events: Record<number, string> = {};
    for (let t = 0; t < (o.ticks ?? 300); t++) {
      const dodge = t >= (o.dodgeFrom ?? Infinity) && t < (o.dodgeTo ?? Infinity);
      const ev = run.tick(dodge ? 'dodge' : 'play').filter((e) => e.type !== 'bonus');
      if (ev.length) events[luma.length] = ev.map((e) => (e.type === 'miss' ? `miss:${e.who}` : e.type)).join('+');
      for (let k = 0; k < sub; k++) {
        let v = run.view(k / sub);
        if (o.quiet) v = { ...v, playerFlash: { zone: null, age: 99 }, enemyFlash: { zone: null, age: 99 }, ballSurge: 0 };
        g.render(v);
        const px = readCanvas(gpuCanvas);
        luma.push(meanLuminance(px));
        edge.push(edgeLuminance(px));
        z.push(v.ballZ);
        motes.push(g.dust.lit);
      }
    }
    release();
    return { luma, edge, events, z, motes };
  }

  /** Mean luminance of a standard view with the ball moved through depths
   *  `from`..`to`: shows any bump as the depth ring crosses a fixed ring. */
  function depthScan(name: string, from: number, to: number, step: number, w = 700, h = 500): number[] {
    const g = need();
    hooks.hold = true;
    g.resize(w, h, w / 350);
    const out: number[] = [];
    for (let z = from; z <= to + 1e-9; z += step) {
      g.render({ ...standard(name), ballZ: z });
      out.push(meanLuminance(readCanvas(gpuCanvas)));
    }
    release();
    return out;
  }

  /** Set effect strengths on the WebGPU renderer; returns what is now set. */
  function effects(e: Partial<Effects> = {}): Effects {
    return Object.assign(need().effects, e);
  }

  /** For a standard view: the brightest wall value at a bounce strength
   *  (linear, to compare with the bloom knee), and the CPU cost of the
   *  reference map. */
  function bounceInfo(name: string, strength: number): { peak: number; ms: number } {
    const v = standard(name);
    const map = new Float32Array(MAP_FLOATS);
    bounceMap(v, map);
    const t0 = performance.now();
    for (let i = 0; i < 20; i++) bounceMap(v, map);
    return { peak: wallPeak(v, strength), ms: (performance.now() - t0) / 20 };
  }

  /** The GPU's light map for a standard view against the reference in
   *  bounce.ts: the largest difference, and the largest value, over all texels. */
  async function bounceCheck(name: string): Promise<{ ready: boolean; maxDiff: number; maxRef: number; worst: number[] }> {
    const g = need();
    const before = g.effects.bounce;
    g.effects.bounce = 1;
    const v = standard(name);
    hooks.hold = true;
    g.render(v);
    g.effects.bounce = before;
    const { device, lightMap, bounceReady } = g.debug();
    const ref = new Float32Array(MAP_FLOATS);
    bounceMap(v, ref);
    let maxDiff = 0;
    let maxRef = 0;
    let worst: number[] = [];
    for (let layer = 0; layer < LAYERS; layer++) {
      const got = (await readFloatTexture(device, lightMap, layer)).data;
      for (let i = 0; i < got.length; i++) {
        if (i % 4 === 3) continue;
        const r = ref[layer * LW * LH * 4 + i];
        maxRef = Math.max(maxRef, r);
        const dif = Math.abs(got[i] - r);
        if (dif > maxDiff) {
          maxDiff = dif;
          worst = [layer, (i >> 2) % LW, Math.floor((i >> 2) / LW), got[i], r];
        }
      }
    }
    release();
    return { ready: bounceReady, maxDiff, maxRef, worst };
  }

  // --- the bot in the real game loop -----------------------------------------

  let botTimer = 0;
  const botStats = { games: 0, since: 0 };

  /** Let the bot play real games through the game loop until stopped. */
  function bot(level = 1, levels: Levels = 'original'): void {
    botStop();
    freeze(null);
    hooks.input = (s) => botInput(s);
    api.start(level, levels);
    botStats.games = 1;
    botStats.since = performance.now();
    botTimer = window.setInterval(() => {
      if (api.mode() === 'paused') api.resume();
      else if (api.mode() !== 'playing') {
        api.start(level, levels);
        botStats.games++;
      }
    }, 500);
  }

  function botStop(): void {
    clearInterval(botTimer);
    botTimer = 0;
    hooks.input = null;
  }

  function status(): Record<string, unknown> {
    const s = api.state();
    return {
      onGpu: api.onGpu(),
      alive: api.gpu()?.alive ?? false,
      mode: api.mode(),
      level: s?.level,
      tick: s?.tick,
      botSeconds: botTimer ? Math.round((performance.now() - botStats.since) / 1000) : 0,
      botGames: botStats.games,
      canvas: [gpuCanvas.width, gpuCanvas.height],
    };
  }

  // --- pass timings --------------------------------------------------------------

  let samples: Record<string, number>[] = [];
  let intervals: number[] = [];
  let timingOn = false;
  let lastRaf = 0;
  const tickInterval = (now: number): void => {
    if (!timingOn) return;
    if (lastRaf) intervals.push(now - lastRaf);
    lastRaf = now;
    requestAnimationFrame(tickInterval);
  };

  /** Start or stop measuring. Starting clears what was gathered before. */
  function timing(on: boolean): boolean {
    const t = api.gpu()?.timer ?? null;
    samples = [];
    intervals = [];
    lastRaf = 0;
    if (t) {
      t.active = on;
      t.onSample = on ? (s) => samples.push(s) : null;
    }
    if (on && !timingOn) requestAnimationFrame(tickInterval);
    timingOn = on;
    return t !== null;
  }

  /** What has been gathered: milliseconds of GPU time per pass, and the time
   *  between animation frames. `gpu` is false where the browser has no timestamp queries. */
  function timingReport(): Record<string, unknown> {
    const summary = (v: number[]) => {
      if (v.length === 0) return null;
      const s = [...v].sort((a, b) => a - b);
      const r = (x: number) => Math.round(x * 1000) / 1000;
      return { n: s.length, mean: r(s.reduce((a, b) => a + b, 0) / s.length), median: r(s[s.length >> 1]), p95: r(s[Math.floor(s.length * 0.95)]), max: r(s[s.length - 1]) };
    };
    const names = [...new Set(samples.flatMap((s) => Object.keys(s)))];
    const passes = Object.fromEntries(names.map((n) => [n, summary(samples.map((s) => s[n]).filter((x) => x !== undefined))]));
    const total = summary(samples.filter((s) => names.every((n) => n in s)).map((s) => names.reduce((a, n) => a + s[n], 0)));
    return { gpu: api.gpu()?.timer != null, canvas: [gpuCanvas.width, gpuCanvas.height], passes, total, frameInterval: summary(intervals) };
  }

  /** The running averages, for the panel. */
  function timingNow(): string {
    const t = api.gpu()?.timer;
    if (!t) return 'no timestamp queries here';
    const parts = Object.entries(t.ms).map(([k, v]) => `${k} ${v.toFixed(2)}`);
    const recent = intervals.slice(-60);
    const fps = recent.length ? 1000 / (recent.reduce((a, b) => a + b, 0) / recent.length) : 0;
    return `${parts.join('  ')} ms  ${fps.toFixed(0)} fps`;
  }

  const cb = { line, spill, effects, bounceInfo, bounceCheck, depthScan, trace, flashes, timing, timingReport, timingNow, views: Object.keys(STANDARD), standard, freeze, capture, fingerprint, release, compare, png, seqStart, seqNext, bot, botStop, status };
  (window as unknown as { __cb: typeof cb }).__cb = cb;

  if (new URLSearchParams(location.search).has('harness')) panel(cb);
}

/** The on-page controls. Later phases add a row for each effect here. */
function panel(cb: { timing(on: boolean): boolean; timingNow(): string; views: string[]; freeze(name: string | null): void; bot(level: number, levels: Levels): void; botStop(): void }): void {
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;left:8px;top:8px;z-index:99;font:12px/1.5 monospace;color:#9fc;background:#000c;padding:6px 8px;border:1px solid #264;max-width:260px';
  const row = (label: string): HTMLDivElement => {
    const r = document.createElement('div');
    r.append(label + ' ');
    box.append(r);
    return r;
  };
  const button = (parent: HTMLElement, text: string, act: () => void): void => {
    const b = document.createElement('button');
    b.textContent = text;
    b.style.cssText = 'font:inherit;color:inherit;background:#132;border:1px solid #264;margin:1px;cursor:pointer';
    b.addEventListener('click', act);
    parent.append(b);
  };
  const v = row('view');
  for (const name of cb.views) button(v, name, () => (cb.botStop(), cb.freeze(name)));
  button(v, 'game', () => (cb.botStop(), cb.freeze(null)));
  const b = row('bot');
  for (const [text, level, levels] of [['1', 1, 'original'], ['10 (fastest)', 10, 'original'], ['new 12', 12, 'new']] as const) button(b, text, () => cb.bot(level, levels));
  button(b, 'stop', () => cb.botStop());
  const t = row('gpu');
  const readout = document.createElement('span');
  let shown = 0;
  button(t, 'time', () => {
    cb.timing(true);
    shown ||= window.setInterval(() => (readout.textContent = ' ' + cb.timingNow()), 500);
  });
  t.append(readout);
  document.body.append(box);
}
