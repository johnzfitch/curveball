// The one uniform block every pass reads: a View packed into ten vec4f, then two
// of effect settings (see effects.ts).

import { centreX, centreY, type Zone } from '../../sim/sim';
import type { Flash, View } from '../../view';

export const UNIFORM_FLOATS = 48;

// Sprite 59/75 flash alphas, as in the classic renderer.
const HIT_ALPHA = [256, 238, 219, 201, 182, 164, 145, 127, 108, 90];
const OTHER_ALPHA = [192, 181, 169, 158, 147, 135, 124, 113, 101, 90];
const ZONES: Zone[] = ['UR', 'UL', 'BL', 'BR', 'C'];

/** How much the zones that were not hit light up, relative to the original's
 *  75%. The original's contrast (100% vs 75% white) is lost once the flash is
 *  an HDR glow, so here the other zones are held back to keep the hit quadrant
 *  readable. A centre hit lights the whole paddle. */
const OTHER_ZONES = 0.18;

/** Ticks a flash takes to reach full strength. */
const FLASH_SWELL_TICKS = 2;

/** Flash strength 0..1 for a zone, interpolated between the original's frames. */
function flashAmount(f: Flash, zone: Zone, gain: number, ticks: number): number {
  // a shorter flash plays the same fade faster, so it still ends at nothing
  const age = ticks === 9 ? f.age : (f.age * 9) / ticks;
  if (!f.zone || age < 0 || age >= 9) return 0;
  const i = Math.floor(age);
  // The original's flash is at full strength on its first frame. Here it
  // swells over the first two ticks (a fifteenth of a second) instead: an
  // instant jump in brightness, repeated every rally, reads as a strobe.
  const swell = Math.min(1, f.age / FLASH_SWELL_TICKS);
  const attack = swell * swell * (3 - 2 * swell);
  const at = (table: number[]) => (gain * (attack * (table[i] + (table[i + 1] - table[i]) * (age - i) - 90))) / 166;
  if (f.zone === 'C' || f.zone === zone) return at(HIT_ALPHA);
  return at(OTHER_ALPHA) * OTHER_ZONES;
}

/** Slots, as vec4f indices: 0 canvas size, scale, time; 1 ball; 2 ball state;
 *  3 player; 4 opponent; 5-6 player flash; 7-8 opponent flash; 9 court. */
export function packView(u: Float32Array, v: View, width: number, height: number, scale: number, flashGain = 1, flashTicks = 9): void {
  const c = v.cfg;
  u.set([width, height, scale, v.time], 0);
  u.set([v.ballX, v.ballY, v.ballZ, v.ball ? v.ballFade : 0], 4);
  u.set([v.ballStop, v.ballPower, v.ballSurge, 0], 8);
  const playerOn = v.playerX > -500 ? 1 : 0;
  u.set([v.playerX, v.playerY, playerOn, 0], 12);
  u.set([v.enemyX, v.enemyY, v.enemy ? 1 : 0, 0], 16);
  const pf = ZONES.map((z) => flashAmount(v.playerFlash, z, flashGain, flashTicks));
  const ef = ZONES.map((z) => flashAmount(v.enemyFlash, z, flashGain, flashTicks));
  u.set([pf[0], pf[1], pf[2], pf[3], pf[4], 0, 0, 0], 20);
  u.set([ef[0], ef[1], ef[2], ef[3], ef[4], 0, 0, 0], 28);
  u.set([centreX(c), centreY(c), (c.right - c.left) / 2, (c.bottom - c.top) / 2], 36);
}
