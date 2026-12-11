// Optional effects of the WebGPU renderer and their strengths. Everything at
// zero draws exactly the picture the renderer drew before they existed.

export interface Effects {
  /** Bounce light on the walls: 0 off, otherwise its strength. */
  bounce: number;
  /** Dust in the ball's light: 0 off, otherwise its brightness. */
  dust: number;
  /** How far from the ball, in sim depth units, dust stays lit. */
  dustRange: number;
  /** Share of grid cells that hold a mote, 0..1. */
  dustDensity: number;
  /** Stretch of the lit zone along the tunnel (1 = a sphere). */
  dustStretch: number;
}

export const NO_EFFECTS: Effects = { bounce: 0, dust: 0, dustRange: 14, dustDensity: 0.5, dustStretch: 1 };

/** Uniform slots 10 and 11. */
export function packEffects(u: Float32Array, e: Effects): void {
  u.set([e.bounce, e.dust, e.dustRange, e.dustDensity, e.dustStretch, 0, 0, 0], 40);
}
