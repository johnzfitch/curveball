// Optional effects of the WebGPU renderer and their strengths. Everything at
// zero draws exactly the picture the renderer drew before they existed.

export interface Effects {
  /** Bounce light on the walls: 0 off, otherwise its strength. */
  bounce: number;
  /** True mirror walls: 0 off, otherwise how strongly the walls mirror. */
  mirror: number;
  /** How much each wall panel's tilt and finish differ, 0..1. */
  panels: number;
  /** How fast a mirrored line widens with the distance its light travels. */
  mirrorRough: number;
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

export const NO_EFFECTS: Effects = { bounce: 0, mirror: 0, panels: 0, mirrorRough: 0.03, dust: 0, dustAmount: 36, dustCarry: 0.8, dustReach: 60, dustShape: 0, dustColor: 0, dustSize: 1 };

/** The dust as it is shown: a pale haze of fine specks. */
export const DUST: Pick<Effects, 'dust' | 'dustAmount' | 'dustCarry' | 'dustReach' | 'dustShape' | 'dustColor' | 'dustSize'> = { dust: 0.3, dustAmount: 200, dustCarry: 0.8, dustReach: 94, dustShape: 0, dustColor: 2, dustSize: 0.6 };

/** The mirror walls as they are shown. */
export const MIRROR: Pick<Effects, 'mirror' | 'panels' | 'mirrorRough'> = { mirror: 0.35, panels: 0.6, mirrorRough: 0.03 };

/** Uniform slots 10 and 11. */
export function packEffects(u: Float32Array, e: Effects): void {
  u.set([e.bounce, e.mirror, e.panels, e.mirrorRough, 0, 0, 0, 0], 40);
}
