// Pointer input -> a paddle target in stage units, plus serve presses.
//
// Mouse and pen are absolute, as in the original. Touch is a relative drag
// anywhere on screen: an absolute touch would teleport the target on
// touch-down (a huge paddle delta, so a free Super Curve) and the finger would
// cover the paddle and ball.

import { STAGE_H, STAGE_W } from './view';

/** Stage units moved per stage unit of finger travel. 1.4 crosses the court in
 *  about 60% of the stage width. */
const TOUCH_GAIN = 1.68;
const TAP_MS = 250;
const TAP_SLOP_PX = 10;

/** Flash reports the mouse in twips; quantizing also keeps replays portable. */
const q = (v: number) => Math.round(v * 20) / 20;

export interface StageRect {
  left: number;
  top: number;
  /** CSS pixels per stage unit. */
  scale: number;
}

export class PointerInput {
  /** Paddle target, stage units. */
  x = STAGE_W / 2;
  y = STAGE_H / 2;
  private servePending = false;
  private primary: { id: number; lastX: number; lastY: number; downX: number; downY: number; downT: number; moved: boolean } | null = null;
  /** True once any touch has been seen; the UI uses it to word its hints. */
  touchSeen = false;
  onGesture: () => void = () => {};

  constructor(target: HTMLElement, private rect: () => StageRect) {
    const opts: AddEventListenerOptions = { passive: false };
    target.addEventListener('pointerdown', this.down, opts);
    target.addEventListener('pointermove', this.move, opts);
    target.addEventListener('pointerup', this.up, opts);
    target.addEventListener('pointercancel', this.cancel, opts);
    target.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** Read and clear the serve press. */
  takeServe(): boolean {
    const s = this.servePending;
    this.servePending = false;
    return s;
  }

  /** Put the target somewhere (e.g. on the paddle when a game starts). */
  setTarget(x: number, y: number): void {
    this.x = q(x);
    this.y = q(y);
  }

  private absolute(e: PointerEvent): void {
    const r = this.rect();
    this.x = q((e.clientX - r.left) / r.scale);
    this.y = q((e.clientY - r.top) / r.scale);
  }

  private down = (e: PointerEvent): void => {
    this.onGesture();
    if (e.pointerType === 'touch') {
      e.preventDefault();
      this.touchSeen = true;
      if (this.primary) {
        // second finger while dragging: serve with whatever spin the drag has
        this.servePending = true;
        return;
      }
      this.primary = { id: e.pointerId, lastX: e.clientX, lastY: e.clientY, downX: e.clientX, downY: e.clientY, downT: performance.now(), moved: false };
      return;
    }
    this.absolute(e);
    if (e.button === 0) this.servePending = true;
  };

  private move = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') {
      e.preventDefault();
      const p = this.primary;
      if (!p || p.id !== e.pointerId) return;
      const r = this.rect();
      const k = TOUCH_GAIN / r.scale;
      // Keep the target inside the stage so the paddle never has to "unwind".
      this.x = q(Math.max(0, Math.min(STAGE_W, this.x + (e.clientX - p.lastX) * k)));
      this.y = q(Math.max(0, Math.min(STAGE_H, this.y + (e.clientY - p.lastY) * k)));
      p.lastX = e.clientX;
      p.lastY = e.clientY;
      if (Math.hypot(e.clientX - p.downX, e.clientY - p.downY) > TAP_SLOP_PX) p.moved = true;
      return;
    }
    this.absolute(e);
  };

  private up = (e: PointerEvent): void => {
    // On touch, pointerdown is not a user activation; pointerup is.
    this.onGesture();
    if (e.pointerType !== 'touch') return;
    const p = this.primary;
    if (!p || p.id !== e.pointerId) return;
    if (!p.moved && performance.now() - p.downT < TAP_MS) this.servePending = true;
    this.primary = null;
  };

  private cancel = (e: PointerEvent): void => {
    if (this.primary && this.primary.id === e.pointerId) this.primary = null;
  };
}
