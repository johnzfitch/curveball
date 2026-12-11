// Optional effects of the WebGPU renderer and their strengths. Everything at
// zero draws exactly the picture the renderer drew before they existed.

export interface Effects {
  /** Bounce light on the walls: 0 off, otherwise its strength. */
  bounce: number;
  /** Dust shaken off the ball when it is struck: 0 off, otherwise how bright
   *  a mote is at the ball's surface (linear light; keep it under 0.5). */
  dust: number;
  /** Motes shaken loose by one paddle hit. */
  dustAmount: number;
  /** Share of the ball's speed a mote leaves with, 0..1. */
  dustCarry: number;
  /** How far the ball's light reaches to show a mote, stage units. */
  dustReach: number;
}

export const NO_EFFECTS: Effects = { bounce: 0, dust: 0, dustAmount: 36, dustCarry: 0.8, dustReach: 60 };

/** Uniform slots 10 and 11. */
export function packEffects(u: Float32Array, e: Effects): void {
  u.set([e.bounce, 0, 0, 0, 0, 0, 0, 0], 40);
}
