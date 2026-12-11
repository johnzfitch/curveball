// What the game loop hands the development harness. Types only: nothing
// here reaches the production bundle.

import type { GpuRenderer } from '../render/gpu/renderer';
import type { Input, State } from '../sim/sim';
import type { View } from '../view';

export interface DevHooks {
  /** Replaces the view the loop would draw. */
  view: ((time: number) => View | null) | null;
  /** Replaces the pointer: a bot playing through the real loop. */
  input: ((s: State) => Input) | null;
  /** The loop draws nothing: the harness is rendering frames itself. */
  hold: boolean;
}

export interface DevApi {
  hooks: DevHooks;
  gpu(): GpuRenderer | null;
  /** True while the WebGPU renderer is the one drawing. */
  onGpu(): boolean;
  /** Start a real game with unlimited lives. */
  start(level: number, levels: 'original' | 'new'): void;
  /** Carry on after the window lost focus and the game paused itself. */
  resume(): void;
  state(): State | null;
  mode(): string;
  /** Lay the canvases out again at the window's size. */
  layout(): void;
}
