// Canvas2D renderer in the look of the original SWF. It is the fallback where
// WebGPU is unavailable and the visual check that the sim matches the original.

import { depthScale } from '../sim/math';
import { centreX, centreY, type Zone } from '../sim/sim';
import { STAGE_H, STAGE_W, type Flash, type Renderer, type View } from '../view';

// shapes/6.svg: nine rings, colour and stroke fading with depth
const RING_COLOURS = ['#00ff66', '#00ea5e', '#00d555', '#00bf4d', '#00aa44', '#00953c', '#008033', '#006a2b', '#005522'];
const RING_WIDTHS = [1.0, 0.8, 0.65, 0.55, 0.45, 0.35, 0.3, 0.25, 0.25];

// Sprite 59/75 flash: alpha of the hit zone and of the other zones per frame
const HIT_ALPHA = [256, 238, 219, 201, 182, 164, 145, 127, 108, 90];
const OTHER_ALPHA = [192, 181, 169, 158, 147, 135, 124, 113, 101, 90];
const REST_ALPHA = 90 / 256;

function flashAlpha(flash: Flash, zone: Zone): number {
  if (!flash.zone || flash.age >= 10 || flash.age < 0) return REST_ALPHA;
  const table = flash.zone === zone ? HIT_ALPHA : OTHER_ALPHA;
  const i = Math.min(9, Math.floor(flash.age));
  return table[i] / 256;
}

export class ClassicRenderer implements Renderer {
  private ctx: CanvasRenderingContext2D;
  private scale = 1;

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas2D unavailable');
    this.ctx = ctx;
  }

  resize(widthPx: number, heightPx: number, scale: number): void {
    this.canvas.width = widthPx;
    this.canvas.height = heightPx;
    this.scale = scale;
  }

  render(v: View): void {
    const g = this.ctx;
    const c = v.cfg;
    const wx = centreX(c);
    const wy = centreY(c);
    const W = c.right - c.left;
    const H = c.bottom - c.top;

    g.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    g.fillStyle = '#000';
    g.fillRect(0, 0, STAGE_W, STAGE_H);

    // Tunnel. The art is 300x200 at (25,25); the court maths uses 301x201
    // because Flash counted the stroke. Draw the art as it was.
    const ax = 175;
    const ay = 125;
    g.lineJoin = 'miter';
    for (let k = 0; k < 9; k++) {
      const s = depthScale((k * c.depth) / 8);
      g.strokeStyle = RING_COLOURS[k];
      g.lineWidth = Math.max(RING_WIDTHS[k], 1 / this.scale);
      g.strokeRect(ax - 150 * s, ay - 100 * s, 300 * s, 200 * s);
      if (k < 8) {
        const s2 = depthScale(((k + 1) * c.depth) / 8);
        g.beginPath();
        for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          g.moveTo(ax + sx * 150 * s, ay + sy * 100 * s);
          g.lineTo(ax + sx * 150 * s2, ay + sy * 100 * s2);
        }
        g.stroke();
      }
    }

    // Depth ring (sprite 77): follows the ball's z, alpha = 100 - z.
    if (v.ball) {
      const z = Math.max(0, v.ballZ);
      const s = depthScale(z);
      g.globalAlpha = Math.max(0, Math.min(1, (100 - z) / 100));
      g.strokeStyle = '#77fffc';
      g.lineWidth = Math.max(1 * s, 1 / this.scale);
      g.strokeRect(wx - (wx - c.left) * s, wy - (wy - c.top) * s, W * s, H * s);
      g.globalAlpha = 1;
    }

    if (v.enemy) {
      const s = depthScale(c.depth);
      this.paddle(wx - (wx - v.enemyX) * s, wy - (wy - v.enemyY) * s, s, '#ff0000', v.enemyFlash);
    }

    if (v.ball) {
      const s = depthScale(v.ballZ);
      const bx = wx - (wx - v.ballX) * s;
      const by = wy - (wy - v.ballY) * s;
      const r = (c.ballSize / 2) * s;
      // shapes 78/79: radial gradient, highlight up and to the right
      const grad = g.createRadialGradient(bx + 3.75 * s, by - 4.5 * s, 0, bx + 3.75 * s, by - 4.5 * s, 20.9 * s);
      if (v.ballStopped) {
        grad.addColorStop(0, '#ffffff');
        grad.addColorStop(1, '#ff0000');
      } else {
        grad.addColorStop(0, '#ffffff');
        grad.addColorStop(0.129, '#ffffff');
        grad.addColorStop(1, '#3fff11');
      }
      g.fillStyle = grad;
      g.beginPath();
      g.arc(bx, by, r, 0, Math.PI * 2);
      g.fill();
    }

    this.paddle(v.playerX, v.playerY, 1, '#0000ff', v.playerFlash);
  }

  /** Sprites 59 / 75: coloured base at 50% with four white quadrants and a
   *  centre box that flash on a hit. */
  private paddle(x: number, y: number, s: number, colour: string, flash: Flash): void {
    const g = this.ctx;
    g.save();
    g.translate(x, y);
    g.scale(s, s);

    g.globalAlpha = 0.5;
    g.fillStyle = colour;
    g.beginPath();
    g.roundRect(-30, -20, 60, 40, 7.5);
    g.fill();

    // Quadrants, with the centre box area cut out of them.
    g.save();
    g.beginPath();
    g.rect(-30, -20, 60, 40);
    g.roundRect(-7.15, -4.95, 14.3, 9.9, 3);
    g.clip('evenodd');
    g.fillStyle = '#fff';
    const quads: [Zone, number, number, number[]][] = [
      ['UR', 14.1, -9.1, [0, 5.6, 0, 0]],
      ['UL', -14.1, -9.1, [5.6, 0, 0, 0]],
      ['BL', -14.1, 9.1, [0, 0, 0, 5.6]],
      ['BR', 14.1, 9.1, [0, 0, 5.6, 0]],
    ];
    for (const [zone, qx, qy, radii] of quads) {
      g.globalAlpha = flashAlpha(flash, zone);
      g.beginPath();
      g.roundRect(qx - 13.9, qy - 8.9, 27.8, 17.8, radii);
      g.fill();
    }
    g.restore();

    g.globalAlpha = flashAlpha(flash, 'C');
    g.fillStyle = '#fff';
    g.beginPath();
    g.roundRect(-6, -4, 12, 8, 2.5);
    g.fill();
    g.restore();
  }
}
