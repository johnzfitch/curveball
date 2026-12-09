import { Audio } from './audio';
import { PointerInput, type StageRect } from './input';
import { ClassicRenderer } from './render/classic';
import { GpuRenderer } from './render/gpu/renderer';
import { ORIGINAL } from './sim/config';
import { centreX, centreY, createGame, step, type SimEvent, type State } from './sim/sim';
import { STAGE_H, STAGE_W, blend, snapshot, type Flash, type Renderer, type Snapshot, type View } from './view';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const canvas = $<HTMLCanvasElement>('stage');
const ui = $('ui');
const cfg = ORIGINAL;
const TICK = 1 / cfg.tickRate;

const gpuCanvas = $<HTMLCanvasElement>('stage-gpu');
const classic: Renderer = new ClassicRenderer(canvas);
let gpu: Renderer | null = null;
let renderer: Renderer = classic;
let layoutArgs: [number, number, number] = [1, 1, 1];

/** Show one renderer's canvas. `gpu` stays null where WebGPU is unavailable. */
function useRenderer(wantGpu: boolean): void {
  renderer = wantGpu && gpu ? gpu : classic;
  gpuCanvas.hidden = renderer !== gpu;
  canvas.hidden = renderer === gpu;
  renderer.resize(...layoutArgs);
}
function prefersClassic(): boolean {
  try {
    return localStorage.getItem('curveball.renderer') === 'classic';
  } catch {
    return false;
  }
}
void GpuRenderer.create(gpuCanvas, () => {
  gpu = null;
  useRenderer(false);
}).then((r) => {
  gpu = r;
  if (r && !prefersClassic()) useRenderer(true);
});
const audio = new Audio();

// --- layout -----------------------------------------------------------------

const stageRect: StageRect = { left: 0, top: 0, scale: 1 };

function layout(): void {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const scale = Math.min(vw / STAGE_W, vh / STAGE_H);
  const w = STAGE_W * scale;
  const h = STAGE_H * scale;
  // Landscape: centred. Portrait: court at the top, the rest is drag space.
  const portrait = vh > vw * 1.15;
  stageRect.scale = scale;
  stageRect.left = (vw - w) / 2;
  stageRect.top = portrait ? Math.min((vh - h) / 2, vh * 0.08) : (vh - h) / 2;
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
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

type Mode = 'title' | 'playing' | 'paused' | 'over';
let mode: Mode = 'title';
let game: State | null = null;
let prev: Snapshot | null = null;
let cur: Snapshot | null = null;
let acc = 0;
let last = 0;
let interpolate = true;
let served = false;
const playerFlash = { zone: null as Flash['zone'], tick: -100 };
const enemyFlash = { zone: null as Flash['zone'], tick: -100 };

const input = new PointerInput($('touch'), () => stageRect);
input.onGesture = () => audio.unlock();

interface Best { score: number; level: number }
function loadBest(): Best | null {
  try {
    const v = JSON.parse(localStorage.getItem('curveball.best') ?? 'null') as Best | null;
    return v && typeof v.score === 'number' ? v : null;
  } catch {
    return null;
  }
}
function saveBest(b: Best): void {
  try {
    localStorage.setItem('curveball.best', JSON.stringify(b));
  } catch {
    /* private mode: the best just isn't kept */
  }
}

// --- UI ---------------------------------------------------------------------

const el = {
  hud: $('hud'), title: $('title'), over: $('over'), paused: $('paused'),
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
  el.hud.hidden = m === 'title';
  if (m === 'title') {
    const b = loadBest();
    el.best.textContent = b ? `best: ${b.score}  (level ${b.level})` : '';
  }
}

function dots(n: number): string {
  return '<i></i>'.repeat(Math.max(0, n));
}

function updateHud(s: State): void {
  if (s.score !== shown.score) el.score.textContent = String((shown.score = s.score));
  if (s.level !== shown.level) el.level.textContent = String((shown.level = s.level)).padStart(2, '0');
  if (s.bonusDisplay !== shown.bonus) el.bonus.textContent = String((shown.bonus = s.bonusDisplay));
  if (s.enemyLives !== shown.eLives) el.enemyLives.innerHTML = dots((shown.eLives = s.enemyLives));
  if (s.playerLives !== shown.pLives) el.playerLives.innerHTML = dots((shown.pLives = s.playerLives));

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
  game = createGame(cfg);
  input.setTarget(centreX(cfg), centreY(cfg));
  input.takeServe();
  prev = cur = snapshot(game);
  acc = 0;
  served = false;
  playerFlash.zone = enemyFlash.zone = null;
  Object.assign(shown, { score: -1, level: -1, bonus: -1, eLives: -1, pLives: -1 });
  setMode('playing');
}

function endGame(s: State): void {
  const b = loadBest();
  const isBest = !b || s.score > b.score;
  if (isBest) saveBest({ score: s.score, level: s.level });
  el.overScore.textContent = String(s.score);
  el.overLevel.textContent = String(s.level);
  el.overBest.textContent = isBest ? 'new personal best!' : `best: ${b!.score}  (level ${b!.level})`;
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
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause();
});
window.addEventListener('blur', pause);
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') mode === 'paused' ? resume() : pause();
  else if (e.key === 'm' || e.key === 'M') audio.muted = !audio.muted;
  else if (e.key === 'i' || e.key === 'I') interpolate = !interpolate;
  else if (e.key === 'c' || e.key === 'C') {
    const toClassic = renderer !== classic;
    useRenderer(!toClassic);
    try {
      localStorage.setItem('curveball.renderer', toClassic ? 'classic' : 'gpu');
    } catch {
      /* not kept */
    }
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
    switch (e.type) {
      case 'wall':
        audio.play(e.axis === 'x' ? 'wallBounce1' : 'wallBounce2', pan(s.ballPosX));
        break;
      case 'serve':
        served = true;
        playerFlash.zone = e.zone;
        playerFlash.tick = s.tick;
        audio.play('pPaddleBounce', pan(s.paddlePosX));
        break;
      case 'playerHit':
        playerFlash.zone = e.zone;
        playerFlash.tick = s.tick;
        audio.play('pPaddleBounce', pan(s.paddlePosX));
        break;
      case 'enemyHit':
        enemyFlash.zone = e.zone;
        enemyFlash.tick = s.tick;
        audio.play('ePaddleBounce', pan(s.enemyPosX) * 0.5);
        break;
      case 'miss':
        audio.play('missSound');
        break;
      case 'gameOver':
        endGame(s);
        break;
    }
  }
}

// --- loop -------------------------------------------------------------------

const idle: Snapshot = {
  playerX: 0, playerY: 0, enemy: false, enemyX: 0, enemyY: 0,
  ball: false, ballX: 0, ballY: 0, ballZ: 0, ballStopped: false,
};

function frame(now: number): void {
  requestAnimationFrame(frame);
  const t = now / 1000;
  const dt = last ? Math.min(t - last, 0.25) : 0;
  last = t;

  let view: View;
  if (game && cur && prev && mode !== 'title') {
    if (mode === 'playing') {
      acc += dt;
      while (acc >= TICK && mode === 'playing') {
        acc -= TICK;
        prev = cur;
        const events = step(game, { x: input.x, y: input.y, serve: input.takeServe() });
        cur = snapshot(game);
        handle(events, game);
      }
      updateHud(game);
    }
    const a = mode === 'playing' ? acc / TICK : 1;
    const snap = interpolate ? blend(prev, cur, a) : cur;
    view = {
      ...snap,
      cfg,
      time: t,
      playerFlash: { zone: playerFlash.zone, age: game.tick - playerFlash.tick + a },
      enemyFlash: { zone: enemyFlash.zone, age: game.tick - enemyFlash.tick + a },
    };
    if (mode === 'over') view.playerX = -1000; // the original removes the paddle on Game Over
  } else {
    view = { ...idle, playerX: -1000, cfg, time: t, playerFlash: { zone: null, age: 99 }, enemyFlash: { zone: null, age: 99 } };
  }
  renderer.render(view);
}

setMode('title');
requestAnimationFrame(frame);
