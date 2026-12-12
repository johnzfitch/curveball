import { Audio } from './audio';
import { PointerInput, type StageRect } from './input';
import { ClassicRenderer } from './render/classic';
import { DUST, FLASHES, NO_EFFECTS } from './render/gpu/effects';
import { GpuRenderer } from './render/gpu/renderer';
import { BETA_LEVELS, ORIGINAL, ORIGINAL_LEVELS, type LevelRow } from './sim/config';
import { centreX, centreY, createGame, step, type SimEvent, type State } from './sim/sim';
import type { DevHooks } from './dev/hooks';
import { STAGE_H, STAGE_W, ViewTracker, idleView, snapshot, type Renderer, type Snapshot, type View } from './view';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const canvas = $<HTMLCanvasElement>('stage');
const ui = $('ui');
let cfg = ORIGINAL;
const TICK = 1 / cfg.tickRate;

const gpuCanvas = $<HTMLCanvasElement>('stage-gpu');
const classic: Renderer = new ClassicRenderer(canvas);
let gpu: GpuRenderer | null = null;
let renderer: Renderer = classic;
let layoutArgs: [number, number, number] = [1, 1, 1];

/** Show one renderer's canvas. `gpu` stays null where WebGPU is unavailable. */
function useRenderer(wantGpu: boolean): void {
  renderer = wantGpu && gpu ? gpu : classic;
  gpuCanvas.hidden = renderer !== gpu;
  canvas.hidden = renderer === gpu;
  renderer.resize(...layoutArgs);
}

// --- settings ---------------------------------------------------------------

interface Settings {
  startLevel: number;
  unlimitedLives: boolean;
  /** Which level table: the original's ten, or the beta's twelve. */
  levels: 'original' | 'new';
  sound: boolean;
  classic: boolean;
  hdr: boolean;
  /** Beta only: dust shaken off the ball, seen in its light. */
  dust: boolean;
  /** Beta only: which hit flash (an index into FLASHES; 0 is the flash as first made). */
  flash: number;
  /** Beta only: light bounced round the court, worked out in a compute shader. 0 off, then low, medium, high. */
  bounce: number;
}
/** The beta build is served from /beta/ beside the stable one at the root. */
const IS_BETA = import.meta.env.BASE_URL.includes('beta');
/** Bounce light strengths of the beta settings row. */
const BOUNCE = [0, 2, 4, 8];
const BOUNCE_NAMES = ['off', 'low', 'medium', 'high'];
/** Beta scores are kept apart: its gameplay may differ from stable. */
const bestKey = (): string => (IS_BETA ? 'curveball.beta.best' : 'curveball.best') + (settings.levels === 'new' ? '.new' : '');
const levelTable = (): LevelRow[] => (settings.levels === 'new' ? BETA_LEVELS : ORIGINAL_LEVELS);
const maxStartLevel = (): number => levelTable().length;

function loadSettings(): Settings {
  const s: Settings = { startLevel: 1, unlimitedLives: false, levels: 'new', sound: true, classic: false, hdr: false, dust: IS_BETA || import.meta.env.DEV, flash: IS_BETA || import.meta.env.DEV ? 2 : 0, bounce: 0 };
  try {
    const v = JSON.parse(localStorage.getItem('curveball.settings') ?? '{}') as Partial<Settings>;
    if (typeof v.startLevel === 'number') s.startLevel = Math.max(1, Math.floor(v.startLevel));
    if (typeof v.unlimitedLives === 'boolean') s.unlimitedLives = v.unlimitedLives;
    if (v.levels === 'original' || v.levels === 'new') s.levels = v.levels;
    if (typeof v.sound === 'boolean') s.sound = v.sound;
    if (typeof v.hdr === 'boolean') s.hdr = v.hdr;
    // an earlier beta kept a style number here: any style but off is on
    if (typeof v.dust === 'boolean' || typeof v.dust === 'number') s.dust = !!v.dust && (IS_BETA || import.meta.env.DEV);
    if (IS_BETA || import.meta.env.DEV) {
      if (typeof v.flash === 'number' && v.flash >= 0 && v.flash < FLASHES.length) s.flash = Math.floor(v.flash);
      if (typeof v.bounce === 'number' && v.bounce >= 0 && v.bounce < BOUNCE.length) s.bounce = Math.floor(v.bounce);
    }
    if (typeof v.classic === 'boolean') s.classic = v.classic;
    else s.classic = localStorage.getItem('curveball.renderer') === 'classic';
  } catch {
    /* defaults */
  }
  s.startLevel = Math.min(s.levels === 'new' ? BETA_LEVELS.length : ORIGINAL_LEVELS.length, s.startLevel);
  return s;
}
const settings = loadSettings();
function saveSettings(): void {
  try {
    localStorage.setItem('curveball.settings', JSON.stringify(settings));
  } catch {
    /* private mode: settings last for this visit only */
  }
}
/** A game started above level 1 or with unlimited lives is practice: it does
 *  not count toward the personal best. */
let practice = false;
/** Why WebGPU was given up on during this visit, for the settings note. */
let gpuFailure = '';
function dropGpu(why: string): void {
  if (!gpu) return;
  console.warn('Curveball: back to classic graphics:', why);
  gpuFailure = why;
  gpu = null;
  useRenderer(false);
  refreshSettings();
}
void GpuRenderer.create(gpuCanvas, dropGpu).then((r) => {
  gpu = r;
  if (r && settings.hdr) r.setHdr(true);
  applyEffects();
  if (r && !settings.classic) useRenderer(true);
  refreshSettings();
});
const audio = new Audio();
audio.muted = !settings.sound;

// --- layout -----------------------------------------------------------------

const stageRect: StageRect = { left: 0, top: 0, scale: 1 };
/** Resolution multiplier, stepped down by the frame-time watchdog below. */
let quality = 1;
const QUALITY_STEPS = [1, 0.75, 0.55];
let slowTime = 0;
let frameAvg = 1 / 60;
/** Frame time when the last step down was taken; 0 before any step. */
let avgAtLastStep = 0;
let steppingDone = false;

function layout(): void {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  // The canvas box is snapped to whole screen pixels. A box a fraction of a
  // pixel off the canvas's own size makes the browser resample the picture,
  // which softens every one-pixel line.
  const raw = window.devicePixelRatio || 1;
  const snap = (v: number): number => Math.round(v * raw) / raw;
  const fit = Math.min(vw / STAGE_W, vh / STAGE_H);
  const w = Math.floor(STAGE_W * fit * raw) / raw;
  const h = Math.floor(STAGE_H * fit * raw) / raw;
  const scale = w / STAGE_W;
  // Landscape: centred. Portrait: court at the top, the rest is drag space.
  const portrait = vh > vw * 1.15;
  stageRect.scale = scale;
  stageRect.left = snap((vw - w) / 2);
  stageRect.top = snap(portrait ? Math.min((vh - h) / 2, vh * 0.08) : (vh - h) / 2);
  // `quality` lowers the drawing resolution on devices that cannot keep up.
  const dpr = Math.min(raw, 3) * quality;
  for (const cv of [canvas, gpuCanvas]) {
    cv.style.left = `${stageRect.left}px`;
    cv.style.top = `${stageRect.top}px`;
    cv.style.width = `${w}px`;
    cv.style.height = `${h}px`;
  }
  layoutArgs = [Math.round(w * dpr), Math.round(h * dpr), Math.round(w * dpr) / STAGE_W];
  renderer.resize(...layoutArgs);
  ui.style.transform = `translate(${stageRect.left}px, ${stageRect.top}px) scale(${scale})`;
}
window.addEventListener('resize', layout);
window.addEventListener('orientationchange', layout);
layout();

// --- state ------------------------------------------------------------------

type Mode = 'title' | 'settings' | 'playing' | 'paused' | 'over';
let mode: Mode = 'title';
let game: State | null = null;
let prev: Snapshot | null = null;
let cur: Snapshot | null = null;
let acc = 0;
let last = 0;
let interpolate = true;
let served = false;
const tracker = new ViewTracker();

const input = new PointerInput($('touch'), () => stageRect);
input.onGesture = () => audio.unlock();

interface Best { score: number; level: number }
function loadBest(): Best | null {
  try {
    const v = JSON.parse(localStorage.getItem(bestKey()) ?? 'null') as Best | null;
    return v && typeof v.score === 'number' ? v : null;
  } catch {
    return null;
  }
}
function saveBest(b: Best): void {
  try {
    localStorage.setItem(bestKey(), JSON.stringify(b));
  } catch {
    /* private mode: the best just isn't kept */
  }
}

// --- UI ---------------------------------------------------------------------

const el = {
  hud: $('hud'), title: $('title'), over: $('over'), paused: $('paused'), settings: $('settings'),
  lvl: $('lvl'), setLives: $('set-lives'), setSound: $('set-sound'), setGfx: $<HTMLButtonElement>('set-gfx'), setHdr: $<HTMLButtonElement>('set-hdr'), setBeta: $('set-beta'), setLevels: $('set-levels'), setNote: $('set-note'),
  score: $('score'), level: $('level'), bonus: $('bonus'),
  enemyLives: $('enemy-lives'), playerLives: $('player-lives'),
  banner: $('banner'), levelBanner: $('level-banner'), hint: $('hint'),
  best: $('best'), overScore: $('over-score'), overLevel: $('over-level'), overBest: $('over-best'),
};
const shown = { score: -1, level: -1, bonus: -1, eLives: -1, pLives: -1, banner: '', levelBanner: '', hint: '' };

function setMode(m: Mode): void {
  mode = m;
  el.title.hidden = m !== 'title';
  el.over.hidden = m !== 'over';
  el.paused.hidden = m !== 'paused';
  el.settings.hidden = m !== 'settings';
  el.hud.hidden = m === 'title' || m === 'settings';
  if (m === 'title') {
    const b = loadBest();
    el.best.textContent = b ? `best: ${b.score}  (level ${b.level})` : '';
  }
}

function refreshSettings(): void {
  el.lvl.textContent = String(settings.startLevel).padStart(2, '0');
  el.setLives.textContent = settings.unlimitedLives ? 'on' : 'off';
  el.setLevels.textContent = settings.levels === 'new' ? 'new (12)' : 'original (10)';
  el.setSound.textContent = settings.sound ? 'on' : 'off';
  el.setGfx.textContent = gpu && !settings.classic ? 'webgpu' : 'classic';
  el.setGfx.disabled = !gpu;
  // Not gated on the display reporting HDR: Firefox does not report it.
  const hdrPossible = !!gpu && !settings.classic;
  el.setHdr.textContent = gpu?.hdr ? 'on' : 'off';
  el.setHdr.disabled = !hdrPossible;
  el.setBeta.textContent = IS_BETA ? 'on' : 'off';
  $('row-dust').hidden = !(IS_BETA || import.meta.env.DEV) || !gpu || settings.classic;
  $('set-dust').textContent = settings.dust ? 'on' : 'off';
  $('row-flash').hidden = $('row-dust').hidden;
  $('set-flash').textContent = FLASHES[settings.flash].name;
  $('row-bounce').hidden = $('row-dust').hidden;
  $('set-bounce').textContent = BOUNCE_NAMES[settings.bounce];
  const notes: string[] = [];
  if (settings.startLevel > 1 || settings.unlimitedLives) notes.push('practice game: score is not kept as a personal best');
  if (!gpu) notes.push(gpuFailure ? `webgpu stopped (${gpuFailure}); reload to try it again` : 'webgpu is not available in this browser');
  else if (settings.hdr && !gpu.hdr && !settings.classic) notes.push('hdr: this browser cannot show hdr on a webgpu canvas yet');
  else if (gpu.hdr && !GpuRenderer.displayIsHdr()) notes.push('hdr is on, but the browser does not report an hdr display: it may look the same');
  if (gpu && !settings.classic && quality < 1) notes.push(`drawn at ${Math.round(quality * 100)}% resolution because the frame rate dropped: reload for full`);
  el.setNote.textContent = notes.join(' / ');
}

/** "Second Wind!" where the bonus messages go: lives are back to full. */
function secondWind(): void {
  const el = $('wind');
  el.replaceChildren(
    ...[...'Second Wind!'].map((ch, i) => {
      const s = document.createElement('span');
      s.textContent = ch;
      s.style.setProperty('--i', String(i));
      return s;
    }),
  );
  el.setAttribute('aria-label', 'Second Wind!');
}

function dots(n: number): string {
  return '<i></i>'.repeat(Math.max(0, n));
}

function updateHud(s: State): void {
  if (s.score !== shown.score) el.score.textContent = String((shown.score = s.score));
  if (s.level !== shown.level) el.level.textContent = String((shown.level = s.level)).padStart(2, '0');
  if (s.bonusDisplay !== shown.bonus) el.bonus.textContent = String((shown.bonus = s.bonusDisplay));
  if (s.enemyLives !== shown.eLives) el.enemyLives.innerHTML = dots((shown.eLives = s.enemyLives));
  if (s.playerLives !== shown.pLives) {
    shown.pLives = s.playerLives;
    el.playerLives.innerHTML = s.cfg.unlimitedLives ? '<i></i><span class="inf">&infin;</span>' : dots(s.playerLives);
  }

  const banner = s.bannerTicks > 0 ? s.bannerText : '';
  if (banner !== shown.banner) el.banner.textContent = shown.banner = banner;
  // sprite 62 fades the text out over its 60 frames
  el.banner.style.opacity = banner ? String(Math.min(1, s.bannerTicks / 20)) : '0';

  const lb = s.phase === 'levelIntro' ? `Level ${s.level}` : '';
  if (lb !== shown.levelBanner) el.levelBanner.textContent = shown.levelBanner = lb;

  let hint = '';
  if (!served && s.ball && s.ball.speedZ === 0 && !s.ball.stopped) {
    hint = input.touchSeen ? 'drag onto the ball, then tap to serve' : 'click the ball to serve';
  }
  if (hint !== shown.hint) el.hint.textContent = shown.hint = hint;
}

function startGame(): void {
  audio.unlock();
  cfg = { ...ORIGINAL, levels: levelTable(), unlimitedLives: settings.unlimitedLives, refillLivesEvery: settings.levels === 'new' ? 4 : 0 };
  practice = settings.unlimitedLives || settings.startLevel > 1;
  game = createGame(cfg, settings.startLevel);
  input.setTarget(centreX(cfg), centreY(cfg));
  input.takeServe();
  prev = cur = snapshot(game);
  acc = 0;
  served = false;
  tracker.reset();
  Object.assign(shown, { score: -1, level: -1, bonus: -1, eLives: -1, pLives: -1 });
  setMode('playing');
}

function endGame(s: State): void {
  el.overScore.textContent = String(s.score);
  el.overLevel.textContent = String(s.level);
  if (practice) {
    el.overBest.textContent = 'practice game: score not kept';
  } else {
    const b = loadBest();
    const isBest = !b || s.score > b.score;
    if (isBest) saveBest({ score: s.score, level: s.level });
    el.overBest.textContent = isBest ? 'new personal best!' : `best: ${b!.score}  (level ${b!.level})`;
  }
  setMode('over');
}

function pause(): void {
  if (mode === 'playing') setMode('paused');
}
function resume(): void {
  if (mode !== 'paused') return;
  audio.unlock();
  input.takeServe();
  last = 0;
  acc = 0;
  setMode('playing');
}

$('start').addEventListener('click', startGame);
$('menu').addEventListener('click', () => setMode('title'));
$('resume').addEventListener('click', resume);
$('pause-btn').addEventListener('click', pause);
// Leaving from pause is the only way out of an unlimited-lives game.
$('quit').addEventListener('click', () => {
  game = null;
  setMode('title');
});
$('open-settings').addEventListener('click', () => {
  refreshSettings();
  setMode('settings');
});
$('close-settings').addEventListener('click', () => setMode('title'));
const changeLevel = (d: number): void => {
  settings.startLevel = Math.min(maxStartLevel(), Math.max(1, settings.startLevel + d));
  saveSettings();
  refreshSettings();
};
$('lvl-down').addEventListener('click', () => changeLevel(-1));
$('lvl-up').addEventListener('click', () => changeLevel(1));
$('set-lives').addEventListener('click', () => {
  settings.unlimitedLives = !settings.unlimitedLives;
  saveSettings();
  refreshSettings();
});
function setSound(on: boolean): void {
  settings.sound = on;
  audio.muted = !on;
  if (on) audio.unlock();
  saveSettings();
  refreshSettings();
}
function setClassic(on: boolean): void {
  settings.classic = on;
  useRenderer(!on);
  saveSettings();
  refreshSettings();
}
$('set-sound').addEventListener('click', () => setSound(!settings.sound));
$('set-gfx').addEventListener('click', () => setClassic(!settings.classic));
function setHdr(on: boolean): void {
  settings.hdr = on;
  gpu?.setHdr(on);
  saveSettings();
  refreshSettings();
}
/** Toggle from what is on screen, not from the saved wish: the two differ
 *  when HDR was wanted but could not be had at start-up. */
const toggleHdr = (): void => setHdr(!(gpu?.hdr ?? false));
$('set-hdr').addEventListener('click', toggleHdr);
// The display's HDR state can change after load (Windows HDR switched on,
// the window moved to another monitor): try the saved wish again.
if (typeof matchMedia === 'function') {
  matchMedia('(dynamic-range: high)').addEventListener('change', () => {
    if (gpu && settings.hdr) gpu.setHdr(true);
    refreshSettings();
  });
}
// The beta's optional effects. While one is on, the address can override its
// values for tuning:
//   dust: ?dust=0.3&dustamount=200&dustcarry=0.8&dustreach=94&dustshape=1
//         (0 dot, 1 disc) &dustcolor=1 (0 ball, 1 gold, 2 pale, 3 mixed) &dustsize=1.5
//   bounce light: ?bounce=4
//   hit flash: ?flashgain=0.4&flashticks=6&flashspill=0
//   paddle outlines: ?crisp=0 for the earlier soft ones
function applyEffects(): void {
  if (!gpu) return;
  const beta = IS_BETA || import.meta.env.DEV;
  const e = gpu.effects;
  Object.assign(e, NO_EFFECTS);
  if (!beta) return;
  const q = new URLSearchParams(location.search);
  const num = (k: string, v: number): number => (q.has(k) && Number.isFinite(Number(q.get(k))) ? Number(q.get(k)) : v);
  // off is off, whatever the address says
  if (settings.dust) {
    Object.assign(e, DUST);
    e.dust = num('dust', e.dust);
    e.dustAmount = num('dustamount', e.dustAmount);
    e.dustCarry = num('dustcarry', e.dustCarry);
    e.dustReach = num('dustreach', e.dustReach);
    e.dustShape = num('dustshape', e.dustShape);
    e.dustColor = num('dustcolor', e.dustColor);
    e.dustSize = num('dustsize', e.dustSize);
  }
  Object.assign(e, FLASHES[settings.flash].set);
  e.flashGain = num('flashgain', e.flashGain);
  e.flashTicks = Math.max(3, num('flashticks', e.flashTicks));
  e.flashSpill = num('flashspill', e.flashSpill);
  e.crisp = num('crisp', 1);
  if (settings.bounce > 0) e.bounce = num('bounce', BOUNCE[settings.bounce]);
}
$('set-dust').addEventListener('click', () => {
  settings.dust = !settings.dust;
  applyEffects();
  saveSettings();
  refreshSettings();
});
$('set-flash').addEventListener('click', () => {
  settings.flash = (settings.flash + 1) % FLASHES.length;
  applyEffects();
  saveSettings();
  refreshSettings();
});
$('set-bounce').addEventListener('click', () => {
  settings.bounce = (settings.bounce + 1) % BOUNCE.length;
  applyEffects();
  saveSettings();
  refreshSettings();
});
$('set-levels').addEventListener('click', () => {
  settings.levels = settings.levels === 'new' ? 'original' : 'new';
  settings.startLevel = Math.min(maxStartLevel(), settings.startLevel);
  saveSettings();
  refreshSettings();
  setMode(mode);
});
$('set-beta').addEventListener('click', () => {
  location.href = IS_BETA ? '/' : '/beta/';
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause();
});
window.addEventListener('blur', pause);
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') mode === 'paused' ? resume() : pause();
  else if (e.key === 'm' || e.key === 'M') setSound(!settings.sound);
  else if (e.key === 'i' || e.key === 'I') interpolate = !interpolate;
  else if (e.key === 'h' || e.key === 'H') toggleHdr();
  else if (e.key === 'c' || e.key === 'C') {
    if (gpu) setClassic(!settings.classic);
  }
  else if (e.key === 'f' || e.key === 'F') {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.();
  } else if ((e.key === 'Enter' || e.key === ' ') && mode === 'title') startGame();
});

// --- events -> sound and flashes ---------------------------------------------

function pan(x: number): number {
  return ((x - centreX(cfg)) / ((cfg.right - cfg.left) / 2)) * 0.6;
}

function handle(events: SimEvent[], s: State): void {
  for (const e of events) {
    tracker.on(e, s.tick);
    switch (e.type) {
      case 'wall':
        audio.play(e.axis === 'x' ? 'wallBounce1' : 'wallBounce2', pan(s.ballPosX));
        break;
      case 'serve':
        served = true;
        audio.play('pPaddleBounce', pan(s.paddlePosX));
        break;
      case 'playerHit':
        audio.play('pPaddleBounce', pan(s.paddlePosX));
        break;
      case 'enemyHit':
        audio.play('ePaddleBounce', pan(s.enemyPosX) * 0.5);
        break;
      case 'miss':
        audio.play('missSound');
        break;
      case 'secondWind':
        secondWind();
        break;
      case 'gameOver':
        endGame(s);
        break;
    }
  }
}

// --- loop -------------------------------------------------------------------

/** Set by the development harness, which only a development build loads. */
const dev: DevHooks = { view: null, input: null, hold: false };

function frame(now: number): void {
  requestAnimationFrame(frame);
  if (dev.hold) {
    lastFrameAt = performance.now();
    return;
  }
  const t = now / 1000;
  const dt = last ? Math.min(t - last, 0.25) : 0;
  last = t;

  // Watchdog: if the WebGPU renderer runs below about 45 fps for two seconds,
  // drop the resolution one step. It never steps back up, so it cannot hunt.
  if (mode === 'playing' && renderer === gpu && dt > 0 && dt < 0.2) {
    frameAvg += (dt - frameAvg) * 0.05;
    slowTime = frameAvg > 1 / 45 ? slowTime + dt : 0;
    const i = QUALITY_STEPS.indexOf(quality);
    if (slowTime > 2 && !steppingDone) {
      // A step that did not help (a browser capped at 30 fps, say) means
      // resolution is not the bottleneck: undo it and stop adjusting.
      const helped = avgAtLastStep === 0 || frameAvg < avgAtLastStep * 0.9;
      if (!helped) {
        quality = QUALITY_STEPS[i - 1];
        steppingDone = true;
        layout();
        refreshSettings();
      } else if (i < QUALITY_STEPS.length - 1) {
        avgAtLastStep = frameAvg;
        quality = QUALITY_STEPS[i + 1];
        layout();
        refreshSettings();
      } else steppingDone = true;
      slowTime = 0;
    }
  }

  let view: View;
  if (game && cur && prev && mode !== 'title') {
    if (mode === 'playing') {
      acc += dt;
      while (acc >= TICK && mode === 'playing') {
        acc -= TICK;
        prev = cur;
        const events = step(game, dev.input?.(game) ?? { x: input.x, y: input.y, serve: input.takeServe() });
        cur = snapshot(game);
        handle(events, game);
      }
      updateHud(game);
    }
    view = tracker.view(game, prev, cur, mode === 'playing' ? acc / TICK : 1, t, interpolate);
    if (mode === 'over') view.playerX = -1000; // the original removes the paddle on Game Over
  } else {
    view = idleView(cfg, t);
  }
  view = dev.view?.(t) ?? view;
  lastFrameAt = performance.now();
  try {
    renderer.render(view);
  } catch (e) {
    if (renderer !== gpu) throw e;
    dropGpu(e instanceof Error ? e.message : 'drawing failed');
  }
}

// Seen in Firefox: the graphics device is lost and the page then gets no more
// animation frames, so nothing in frame() can react. A timer still runs:
// if the page is in view and WebGPU has drawn nothing for a while, hide its
// canvas and carry on in classic graphics.
let lastFrameAt = performance.now();
let stalls = 0;
setInterval(() => {
  if (renderer !== gpu || !gpu) return;
  if (!gpu.alive) dropGpu('the graphics device was lost');
  else if (document.visibilityState === 'visible' && document.hasFocus() && performance.now() - lastFrameAt > 2000) {
    // twice in a row: one stale reading is normal when the computer wakes
    if (++stalls >= 2) dropGpu('it stopped drawing');
  } else stalls = 0;
}, 500);

setMode('title');
requestAnimationFrame(frame);

if (import.meta.env.DEV) {
  void import('./dev/harness').then((m) =>
    m.install({
      hooks: dev,
      gpu: () => gpu,
      onGpu: () => gpu !== null && renderer === gpu,
      start: (level, levels) => {
        Object.assign(settings, { startLevel: level, levels, unlimitedLives: true });
        startGame();
      },
      resume,
      state: () => game,
      mode: () => mode,
      layout,
    }),
  );
}
