import { describe, expect, it } from 'vitest';
import { atan, depthScale } from '../src/sim/math';
import { BETA_LEVELS, ORIGINAL, ORIGINAL_LEVELS, type SimConfig } from '../src/sim/config';
import { centreX, centreY, createGame, step, type Input, type SimEvent, type State } from '../src/sim/sim';

const WX = centreX(ORIGINAL);
const WY = centreY(ORIGINAL);
const still: Input = { x: WX, y: WY, serve: false };

/** Run until the ball exists and has ticked once, pointer held at (x, y). */
function toServe(s: State, x = WX, y = WY): void {
  for (let i = 0; i < 400 && !(s.ball && s.ball.hasTicked); i++) step(s, { x, y, serve: false });
  expect(s.ball).not.toBeNull();
}

function run(s: State, n: number, input: (s: State) => Input): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < n; i++) out.push(...step(s, input(s)));
  return out;
}

describe('math', () => {
  it('atan matches Math.atan to 1e-15', () => {
    for (let x = -50; x <= 50; x += 0.0137) {
      expect(Math.abs(atan(x) - Math.atan(x))).toBeLessThan(1e-15);
    }
  });
  it('projection is 1 at the player plane and 0.25 at the enemy plane', () => {
    expect(depthScale(0)).toBe(1);
    expect(depthScale(75)).toBeCloseTo(0.25, 6);
  });
  it('tunnel rings in shapes/6.svg sit on the projection', () => {
    const widths = [300, 244, 196.3, 159.5, 132.1, 111.8, 96.4, 84.4, 75];
    widths.forEach((w, k) => expect(300 * depthScale((k * 75) / 8)).toBeCloseTo(w, 0));
  });
});

describe('timeline', () => {
  it('level intro is 45 ticks, enemy on 46, ball on 47, first ball tick on 48', () => {
    const s = createGame();
    run(s, 45, () => still);
    expect(s.enemy).toBeNull();
    step(s, still);
    expect(s.enemy).not.toBeNull();
    expect(s.ball).toBeNull();
    step(s, still);
    expect(s.ball).not.toBeNull();
    expect(s.ball!.hasTicked).toBe(false);
    step(s, still);
    expect(s.ball!.hasTicked).toBe(true);
  });
});

describe('serve', () => {
  it('a stationary serve gets the minimum inward curve and no bonus', () => {
    const s = createGame();
    toServe(s);
    const ev = step(s, { ...still, serve: true });
    expect(ev.some((e) => e.type === 'serve')).toBe(true);
    // paddle exactly at centre: neither "left of centre" nor "below centre"
    // The first ball tick already ran one decay step.
    expect(s.ball!.curveX).toBeCloseTo(-0.01 / 1.004, 12);
    expect(s.ball!.curveY).toBeCloseTo(-0.01 / 1.004, 12);
    expect(s.ball!.speedZ).toBe(2);
    // centre hit pays the accuracy bonus, but a serve pays no hit score
    expect(s.score).toBe(100);
    expect(s.accuracyBonus).toBe(90);
    expect(s.hitScore).toBe(100);
  });

  it('serve is refused when the paddle does not overlap the ball', () => {
    const s = createGame();
    toServe(s, 60, 60);
    const ev = step(s, { x: 60, y: 60, serve: true });
    expect(ev.length).toBe(0);
    expect(s.ball!.speedZ).toBe(0);
  });

  it('a moving paddle curves the serve opposite to its motion', () => {
    const s = createGame();
    toServe(s, WX - 20, WY);
    // sweep right; the ball caches paddle speed one tick late (ball runs first)
    step(s, { x: WX + 20, y: WY, serve: false });
    step(s, { x: WX + 20, y: WY, serve: false });
    const pSpeed = s.ball!.pSpeedX;
    expect(pSpeed).toBeGreaterThan(0);
    step(s, { x: WX + 20, y: WY, serve: true });
    expect(s.ball!.curveX).toBeCloseTo(-pSpeed / 25 / 1.004, 12);
  });
});

describe('flight', () => {
  it('ball reaches the enemy plane after 38 ticks at level 1 and comes back', () => {
    const s = createGame();
    toServe(s);
    step(s, { ...still, serve: true }); // serve tick: z = 2
    const ev = run(s, 37, () => still);
    expect(ev.some((e) => e.type === 'enemyHit')).toBe(true);
    expect(s.ball!.z).toBe(75);
    expect(s.ball!.speedZ).toBe(-2);
  });

  it('wall bounce flips velocity, clamps position and damps that axis curve by 1.2', () => {
    const s = createGame();
    toServe(s);
    step(s, { ...still, serve: true });
    const b = s.ball!;
    b.x = ORIGINAL.right - 15 - 1;
    b.speedX = 3;
    b.curveX = 0.12;
    const ev = step(s, still);
    expect(ev).toContainEqual({ type: 'wall', axis: 'x' });
    expect(b.x).toBe(ORIGINAL.right - 15);
    expect(b.speedX).toBeCloseTo(-3.12, 12);
    expect(b.curveX).toBeCloseTo(0.12 / 1.004 / 1.2, 12);
  });

  it('y is inverted: positive speedY moves the ball up the screen', () => {
    const s = createGame();
    toServe(s);
    step(s, { ...still, serve: true });
    const b = s.ball!;
    b.speedY = 2;
    b.curveY = 0;
    const y0 = b.y;
    step(s, still);
    expect(b.y).toBe(y0 - 2);
  });
});

describe('scoring', () => {
  it('speed bonus drops 25 every 11 ticks of flight', () => {
    const s = createGame();
    toServe(s);
    step(s, { ...still, serve: true });
    run(s, 10, () => still);
    expect(s.bonusDisplay).toBe(3000 - 25);
    run(s, 11, () => still);
    expect(s.bonusDisplay).toBe(3000 - 50);
  });

  it('a player miss costs a life, resets rally bonuses and serves again 20 ticks later', () => {
    const s = createGame();
    toServe(s);
    step(s, { ...still, serve: true });
    const corner: Input = { x: 0, y: 0, serve: false };
    let missTick = -1;
    for (let i = 0; i < 400 && missTick < 0; i++) {
      if (step(s, corner).some((e) => e.type === 'miss' && e.who === 'player')) missTick = s.tick;
    }
    expect(missTick).toBeGreaterThan(0);
    expect(s.playerLives).toBe(4);
    expect(s.accuracyBonus).toBe(100);
    let spawnTick = -1;
    for (let i = 0; i < 40 && spawnTick < 0; i++) {
      if (step(s, corner).some((e) => e.type === 'ballSpawn')) spawnTick = s.tick;
    }
    expect(spawnTick - missTick).toBe(20);
  });
});

// A bot that parks the paddle on the ball; `swipe` adds spin on contact.
function bot(swipe: number) {
  return (s: State): Input => {
    const b = s.ball;
    if (!b) return still;
    if (b.speedZ === 0 && !b.stopped) return { x: b.x, y: b.y, serve: b.hasTicked && s.tick % 3 === 0 };
    const near = b.speedZ < 0 && b.z < 12;
    return { x: b.x + (near ? swipe : 0), y: b.y + (near ? swipe * 0.7 : 0), serve: false };
  };
}

function playOut(cfg: SimConfig, swipe: number, maxTicks: number) {
  const s = createGame(cfg);
  const input = bot(swipe);
  const counts: Record<string, number> = {};
  for (let i = 0; i < maxTicks && s.phase !== 'gameOver'; i++) {
    for (const e of step(s, input(s))) counts[e.type] = (counts[e.type] ?? 0) + 1;
    if (s.ball) {
      expect(Number.isFinite(s.ball.x + s.ball.y + s.ball.z)).toBe(true);
    }
  }
  return { s, counts };
}

describe('whole games', () => {
  it('a bot game is finite, clears levels and never produces NaN', () => {
    const { s, counts } = playOut(ORIGINAL, 40, 200000);
    expect(counts.playerHit).toBeGreaterThan(10);
    expect(counts.levelClear ?? 0).toBeGreaterThan(0);
    expect(Number.isFinite(s.score)).toBe(true);
  });

  it('is deterministic', () => {
    const a = playOut(ORIGINAL, 40, 20000).s;
    const b = playOut(ORIGINAL, 40, 20000).s;
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('runs past level 10 without reading off the level table', () => {
    const s = createGame();
    s.level = 11;
    toServe(s);
    expect(s.speed).toBe(6);
    step(s, { ...still, serve: true });
    expect(Number.isFinite(s.ball!.z)).toBe(true);
  });
});

describe('practice options', () => {
  it('starts at the chosen level with that level\'s speed', () => {
    const s = createGame(ORIGINAL, 4);
    expect(s.level).toBe(4);
    toServe(s);
    step(s, { ...still, serve: true });
    expect(s.ball!.speedZ).toBe(3);
    expect(s.ball!.curveAmount).toBe(17.5);
    expect(s.enemy!.skillFactor).toBe(9);
  });

  it('unlimited lives: a miss costs no life but still resets the rally bonuses', () => {
    const s = createGame({ ...ORIGINAL, unlimitedLives: true });
    toServe(s);
    step(s, { ...still, serve: true });
    expect(s.accuracyBonus).toBe(90);
    const corner: Input = { x: 0, y: 0, serve: false };
    let missed = false;
    for (let i = 0; i < 400 && !missed; i++) missed = step(s, corner).some((e) => e.type === 'miss' && e.who === 'player');
    expect(missed).toBe(true);
    expect(s.playerLives).toBe(5);
    expect(s.accuracyBonus).toBe(100);
    for (let i = 0; i < 40; i++) step(s, corner);
    expect(s.phase).toBe('play');
  });
});

describe('beta level table', () => {
  it('has 12 levels and leaves the original table alone', () => {
    expect(ORIGINAL.levels).toBe(ORIGINAL_LEVELS);
    expect(ORIGINAL_LEVELS).toHaveLength(10);
    expect(ORIGINAL_LEVELS.every((r) => r.enemyCurveAmount === undefined)).toBe(true);
    expect(BETA_LEVELS).toHaveLength(12);
    expect(BETA_LEVELS.slice(0, 6)).toEqual(ORIGINAL_LEVELS.slice(0, 6));
  });

  it('gets harder every level: faster ball, quicker opponent, same swipe-to-arc', () => {
    for (let i = 1; i < BETA_LEVELS.length; i++) {
      expect(BETA_LEVELS[i].speed).toBeGreaterThan(BETA_LEVELS[i - 1].speed);
      expect(BETA_LEVELS[i].skillFactor).toBeLessThan(BETA_LEVELS[i - 1].skillFactor);
    }
    for (const r of BETA_LEVELS.slice(6)) expect(r.curveAmount * r.speed ** 2).toBeCloseTo(165, 0);
  });

  it("the opponent's return curve uses its own divisor when a row gives one", () => {
    const s = createGame({ ...ORIGINAL, levels: BETA_LEVELS }, 12);
    expect(s.curveAmount).toBe(BETA_LEVELS[11].curveAmount);
    expect(s.enemyCurveAmount).toBe(10);
    expect(createGame(ORIGINAL, 7).enemyCurveAmount).toBe(10);
    expect(createGame(ORIGINAL, 1).enemyCurveAmount).toBe(25);
  });
});

describe('lives refill (beta)', () => {
  /** Put the game one tick from the end of a miss flash that clears `level`. */
  function clearLevel(cfg: SimConfig, level: number, livesLeft: number): State {
    const s = createGame(cfg, level);
    toServe(s);
    s.playerLives = livesLeft;
    s.enemyLives = 0;
    s.ball!.stopped = true;
    s.ball!.missTicks = cfg.missAnimTicks - 1;
    const ev = step(s, still);
    expect(ev.some((e) => e.type === 'levelClear')).toBe(true);
    expect(s.level).toBe(level + 1);
    expect(ev.some((e) => e.type === 'secondWind')).toBe(cfg.refillLivesEvery === 4 && [4, 8, 12].includes(level + 1));
    return s;
  }
  const beta: SimConfig = { ...ORIGINAL, levels: BETA_LEVELS, refillLivesEvery: 4 };

  it('sets lives back to full on reaching levels 4, 8 and 12, and nowhere else', () => {
    for (let level = 1; level <= 14; level++) {
      const s = clearLevel(beta, level, 2);
      const reached = level + 1;
      expect(s.playerLives).toBe(reached === 4 || reached === 8 || reached === 12 ? ORIGINAL.playerLives : 2);
    }
  });

  it('is a reset to full, not extra lives', () => {
    expect(clearLevel(beta, 3, ORIGINAL.playerLives).playerLives).toBe(ORIGINAL.playerLives);
  });

  it('is off in the original rules', () => {
    expect(ORIGINAL.refillLivesEvery).toBeUndefined();
    for (const level of [3, 7]) expect(clearLevel(ORIGINAL, level, 2).playerLives).toBe(2);
  });
});
