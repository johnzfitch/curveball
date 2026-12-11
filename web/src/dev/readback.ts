// Reading pixels back for measurement: the HDR scene texture as floats, and
// the canvas as the 8-bit picture the player sees.

function halfToFloat(h: number): number {
  const e = (h >> 10) & 31;
  const m = h & 1023;
  const v = e === 0 ? m * 2 ** -24 : e === 31 ? (m ? NaN : Infinity) : (1 + m / 1024) * 2 ** (e - 15);
  return h & 0x8000 ? -v : v;
}

export interface Pixels<T> {
  w: number;
  h: number;
  /** RGBA, row by row from the top. */
  data: T;
}

/** An rgba16float texture (created with COPY_SRC) as linear floats. */
export async function readFloatTexture(device: GPUDevice, tex: GPUTexture, layer = 0): Promise<Pixels<Float32Array>> {
  const w = tex.width;
  const h = tex.height;
  const stride = Math.ceil((w * 8) / 256) * 256;
  const buf = device.createBuffer({ size: stride * h, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  const enc = device.createCommandEncoder();
  enc.copyTextureToBuffer({ texture: tex, origin: [0, 0, layer] }, { buffer: buf, bytesPerRow: stride }, [w, h, 1]);
  device.queue.submit([enc.finish()]);
  await buf.mapAsync(GPUMapMode.READ);
  const raw = new Uint16Array(buf.getMappedRange());
  const data = new Float32Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const row = (y * stride) / 2;
    for (let i = 0; i < w * 4; i++) data[y * w * 4 + i] = halfToFloat(raw[row + i]);
  }
  buf.unmap();
  buf.destroy();
  return { w, h, data };
}

let scratch: OffscreenCanvas | null = null;

/** The canvas as drawn. Call in the same task as the render that filled it. */
export function readCanvas(canvas: HTMLCanvasElement): Pixels<Uint8ClampedArray> {
  const w = canvas.width;
  const h = canvas.height;
  if (!scratch || scratch.width !== w || scratch.height !== h) scratch = new OffscreenCanvas(w, h);
  const g = scratch.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(canvas, 0, 0);
  return { w, h, data: g.getImageData(0, 0, w, h).data };
}

/** 8-bit pixels as a PNG data URL. */
export function toPng(p: Pixels<Uint8ClampedArray>): string {
  const cv = document.createElement('canvas');
  cv.width = p.w;
  cv.height = p.h;
  const img = new ImageData(p.w, p.h);
  img.data.set(p.data);
  cv.getContext('2d')!.putImageData(img, 0, 0);
  return cv.toDataURL('image/png');
}

export async function sha256(data: ArrayBufferView): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', data as BufferSource);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export interface Diff {
  /** Largest difference in any channel, in the data's own units. */
  max: number;
  mean: number;
  /** Share of pixels whose largest channel difference exceeds each threshold. */
  over: Record<string, number>;
}

/** Per-pixel difference of two pictures of the same size, RGB only.
 *  `rect` limits it to a region: [x0, y0, x1, y1] as fractions of the picture. */
export function diff(a: Pixels<ArrayLike<number>>, b: Pixels<ArrayLike<number>>, thresholds: number[], rect = [0, 0, 1, 1]): Diff {
  if (a.w !== b.w || a.h !== b.h) throw new Error('pictures differ in size');
  const [x0, y0, x1, y1] = [Math.floor(rect[0] * a.w), Math.floor(rect[1] * a.h), Math.ceil(rect[2] * a.w), Math.ceil(rect[3] * a.h)];
  const counts = thresholds.map(() => 0);
  let max = 0;
  let sum = 0;
  let n = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * a.w + x) * 4;
      const d = Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]), Math.abs(a.data[i + 2] - b.data[i + 2]));
      if (d > max) max = d;
      sum += d;
      n++;
      for (let k = 0; k < thresholds.length; k++) if (d > thresholds[k]) counts[k]++;
    }
  }
  return { max, mean: sum / n, over: Object.fromEntries(thresholds.map((t, k) => [String(t), counts[k] / n])) };
}
