// Optional effects of the WebGPU renderer and their strengths. NO_EFFECTS
// draws exactly the picture the renderer drew before they existed.

export interface Effects {
  /** Bounce light on the walls: 0 off, otherwise its strength. */
  bounce: number;
  /** The hit flash on a paddle: its strength (1 as first made). */
  flashGain: number;
  /** How many ticks it lasts (9 as first made). */
  flashTicks: number;
  /** How much of it leaves the paddle: 1 lets it light the walls, the glow
   *  round the paddle and the bloom, 0 keeps all of it on the paddle's face. */
  flashSpill: number;
  /** Paddle outlines: 0 soft glowing bands, 1 sharp lines one pixel soft. */
  crisp: number;
  /** Dust shaken off the ball when it is struck: 0 off, otherwise how bright
   *  a mote is at the ball's surface (linear light; keep it under 0.5). */
  dust: number;
  /** Motes shaken loose by one paddle hit. */
  dustAmount: number;
  /** Share of the ball's speed a mote leaves with, 0..1. */
  dustCarry: number;
  /** How far the ball's light reaches to show a mote, stage units. */
  dustReach: number;
  /** A mote's shape: 0 a soft dot, 1 an out-of-focus disc. */
  dustShape: number;
  /** Its colour: 0 the ball's, 1 warm gold, 2 pale grey, 3 a different soft hue each. */
  dustColor: number;
  /** Size, as a multiple of the usual. */
  dustSize: number;
}

export const NO_EFFECTS: Effects = { bounce: 0, flashGain: 1, flashTicks: 9, flashSpill: 1, crisp: 0, dust: 0, dustAmount: 36, dustCarry: 0.8, dustReach: 60, dustShape: 0, dustColor: 0, dustSize: 1 };

/** The dust as it is shown: a pale haze of fine specks. */
export const DUST: Pick<Effects, 'dust' | 'dustAmount' | 'dustCarry' | 'dustReach' | 'dustShape' | 'dustColor' | 'dustSize'> = { dust: 0.3, dustAmount: 200, dustCarry: 0.8, dustReach: 94, dustShape: 0, dustColor: 2, dustSize: 0.6 };

/** The hit flash strengths offered: the first is the flash as first made. */
export const FLASHES: { name: string; set: Pick<Effects, 'flashGain' | 'flashTicks' | 'flashSpill'> }[] = [
  { name: 'original', set: { flashGain: 1, flashTicks: 9, flashSpill: 1 } },
  { name: 'strong', set: { flashGain: 0.6, flashTicks: 6, flashSpill: 0 } },
  { name: 'medium', set: { flashGain: 0.4, flashTicks: 6, flashSpill: 0 } },
  { name: 'light', set: { flashGain: 0.25, flashTicks: 5, flashSpill: 0 } },
];

/** Uniform slots 10 and 11. */
export function packEffects(u: Float32Array, e: Effects): void {
  u.set([e.bounce, e.flashSpill, e.crisp, 0, 0, 0, 0, 0], 40);
}
