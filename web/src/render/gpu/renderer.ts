// WebGPU renderer, phase 3a: ray-cast tunnel lit by the ball, glass paddles,
// HDR with bloom. It draws from the same View as the classic renderer and
// never feeds anything back into the sim.

import { centreX, centreY, type Zone } from '../../sim/sim';
import type { Flash, Renderer, View } from '../../view';
import sceneSrc from './scene.wgsl?raw';
import postSrc from './post.wgsl?raw';

const HDR: GPUTextureFormat = 'rgba16float';
const BLOOM_LEVELS = 6;
/** In HDR, the brightest parts go up to (1 + this) times SDR white. */
const HDR_BOOST = 1.5;

// Sprite 59/75 flash alphas, as in the classic renderer.
const HIT_ALPHA = [256, 238, 219, 201, 182, 164, 145, 127, 108, 90];
const OTHER_ALPHA = [192, 181, 169, 158, 147, 135, 124, 113, 101, 90];
const ZONES: Zone[] = ['UR', 'UL', 'BL', 'BR', 'C'];

/** How much the zones that were not hit light up, relative to the original's
 *  75%. The original's contrast (100% vs 75% white) is lost once the flash is
 *  an HDR glow, so here the other zones are held back to keep the hit quadrant
 *  readable. A centre hit lights the whole paddle. */
const OTHER_ZONES = 0.18;

/** Flash strength 0..1 for a zone, interpolated between the original's frames. */
function flashAmount(f: Flash, zone: Zone): number {
  if (!f.zone || f.age < 0 || f.age >= 9) return 0;
  const i = Math.floor(f.age);
  const at = (table: number[]) => (table[i] + (table[i + 1] - table[i]) * (f.age - i) - 90) / 166;
  if (f.zone === 'C' || f.zone === zone) return at(HIT_ALPHA);
  return at(OTHER_ALPHA) * OTHER_ZONES;
}

export class GpuRenderer implements Renderer {
  private scenePipeline!: GPURenderPipeline;
  private prefilterPipeline!: GPURenderPipeline;
  private downPipeline!: GPURenderPipeline;
  private upPipeline!: GPURenderPipeline;
  private compositePipeline!: GPURenderPipeline;
  private compositePipelines = new Map<GPUTextureFormat, GPURenderPipeline>();
  private postModule!: GPUShaderModule;
  private sdrFormat: GPUTextureFormat;
  /** True while the canvas is in HDR (extended range) mode. */
  hdr = false;
  private sampler!: GPUSampler;
  private uniforms = new Float32Array(40);
  private uniformBuf!: GPUBuffer;
  private postParams!: GPUBuffer;
  private sceneBind!: GPUBindGroup;

  private sceneTex: GPUTexture | null = null;
  private mips: GPUTexture[] = [];
  private downBinds: GPUBindGroup[] = [];
  private upBinds: GPUBindGroup[] = [];
  private compositeBind: GPUBindGroup | null = null;
  private scale = 1;
  private ok = true;

  private constructor(
    private canvas: HTMLCanvasElement,
    private device: GPUDevice,
    private context: GPUCanvasContext,
    private format: GPUTextureFormat,
  ) {
    this.sdrFormat = format;
  }

  /** Resolves to null when WebGPU is unavailable or anything fails to build. */
  static async create(canvas: HTMLCanvasElement, onLost: (why: string) => void): Promise<GpuRenderer | null> {
    try {
      if (!navigator.gpu) return null;
      const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
      if (!adapter) return null;
      const device = await adapter.requestDevice();
      const context = canvas.getContext('webgpu');
      if (!context) return null;
      const format = navigator.gpu.getPreferredCanvasFormat();
      context.configure({ device, format, alphaMode: 'opaque' });
      const r = new GpuRenderer(canvas, device, context, format);

      device.pushErrorScope('validation');
      device.pushErrorScope('internal');
      r.build();
      const internal = await device.popErrorScope();
      const validation = await device.popErrorScope();
      if (internal || validation) {
        console.warn('WebGPU setup failed:', (internal ?? validation)!.message);
        device.destroy();
        return null;
      }
      void device.lost.then((info) => {
        r.ok = false;
        console.warn('WebGPU device lost:', info.reason, info.message);
        if (info.reason !== 'destroyed') onLost(info.message || 'the graphics device was lost');
      });
      // Errors outside the set-up scopes would otherwise pass unseen.
      device.addEventListener('uncapturederror', (e) => {
        console.warn('WebGPU error:', (e as GPUUncapturedErrorEvent).error.message);
      });
      return r;
    } catch (e) {
      console.warn('WebGPU unavailable:', e);
      return null;
    }
  }

  private build(): void {
    const d = this.device;
    const scene = d.createShaderModule({ code: sceneSrc });
    const post = d.createShaderModule({ code: postSrc });
    const fullscreen = (module: GPUShaderModule, entry: string, format: GPUTextureFormat, additive = false): GPURenderPipeline =>
      d.createRenderPipeline({
        layout: 'auto',
        vertex: { module, entryPoint: 'vs' },
        fragment: {
          module,
          entryPoint: entry,
          targets: [additive ? { format, blend: { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: { srcFactor: 'one', dstFactor: 'one' } } } : { format }],
        },
        primitive: { topology: 'triangle-list' },
      });
    this.scenePipeline = fullscreen(scene, 'fs', HDR);
    this.prefilterPipeline = fullscreen(post, 'prefilter', HDR);
    this.downPipeline = fullscreen(post, 'down', HDR);
    this.upPipeline = fullscreen(post, 'up', HDR, true);
    this.postModule = post;
    this.compositePipeline = this.compositeFor(this.format);
    this.sampler = d.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
    this.uniformBuf = d.createBuffer({ size: this.uniforms.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.postParams = d.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    // The canvas format is not an -srgb one, so the shader encodes.
    this.writePostParams();
    this.sceneBind = d.createBindGroup({
      layout: this.scenePipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: this.uniformBuf } }],
    });
  }

  private compositeFor(format: GPUTextureFormat): GPURenderPipeline {
    let p = this.compositePipelines.get(format);
    if (!p) {
      p = this.device.createRenderPipeline({
        layout: 'auto',
        vertex: { module: this.postModule, entryPoint: 'vs' },
        fragment: { module: this.postModule, entryPoint: 'composite', targets: [{ format }] },
        primitive: { topology: 'triangle-list' },
      });
      this.compositePipelines.set(format, p);
    }
    return p;
  }

  private writePostParams(): void {
    // bloom strength; sRGB-encode in the shader unless the format does it; HDR highlight boost
    const encode = this.format.endsWith('-srgb') ? 0 : 1;
    this.device.queue.writeBuffer(this.postParams, 0, new Float32Array([0.3, encode, this.hdr ? HDR_BOOST : 0, 0]));
  }

  private bindComposite(): void {
    if (!this.sceneTex || this.mips.length === 0) return;
    this.compositeBind = this.device.createBindGroup({
      layout: this.compositePipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: this.sceneTex.createView() },
        { binding: 1, resource: this.sampler },
        { binding: 2, resource: this.mips[0].createView() },
        { binding: 3, resource: { buffer: this.postParams } },
      ],
    });
  }

  /** Whether this display and browser can show brighter-than-white output. */
  static displayIsHdr(): boolean {
    // `?forcehdr` skips the display check, to exercise the HDR path on any screen.
    if (location.search.includes('forcehdr')) return true;
    return typeof matchMedia === 'function' && matchMedia('(dynamic-range: high)').matches;
  }

  /** Switch HDR output on or off. Returns the state actually in effect: the
   *  browser may refuse extended range, in which case it stays SDR. */
  setHdr(on: boolean): boolean {
    if (!this.ok) return false;
    const apply = (hdr: boolean): boolean => {
      const format: GPUTextureFormat = hdr ? 'rgba16float' : this.sdrFormat;
      const config: GPUCanvasConfiguration = { device: this.device, format, alphaMode: 'opaque' };
      if (hdr) (config as GPUCanvasConfiguration & { toneMapping?: { mode: string } }).toneMapping = { mode: 'extended' };
      try {
        this.context.configure(config);
      } catch {
        return false;
      }
      if (hdr) {
        const got = (this.context as GPUCanvasContext & { getConfiguration?: () => { toneMapping?: { mode?: string } } | null }).getConfiguration?.();
        // Refuse only on an explicit 'standard'. Firefox reports no tone mapping
        // at all and still shows a float canvas in extended range.
        if (got?.toneMapping && got.toneMapping.mode !== 'extended') return false;
      }
      this.format = format;
      this.hdr = hdr;
      return true;
    };
    if (!(on && apply(true))) apply(false);
    this.compositePipeline = this.compositeFor(this.format);
    this.writePostParams();
    this.bindComposite();
    return this.hdr;
  }

  resize(widthPx: number, heightPx: number, scale: number): void {
    if (!this.ok) return;
    const d = this.device;
    const w = Math.max(1, Math.min(widthPx, d.limits.maxTextureDimension2D));
    const h = Math.max(1, Math.min(heightPx, d.limits.maxTextureDimension2D));
    this.canvas.width = w;
    this.canvas.height = h;
    this.scale = scale;

    this.sceneTex?.destroy();
    for (const m of this.mips) m.destroy();
    const usage = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING;
    // Development builds read the scene back to measure it.
    this.sceneTex = d.createTexture({ size: [w, h], format: HDR, usage: usage | (import.meta.env.DEV ? GPUTextureUsage.COPY_SRC : 0) });
    this.mips = [];
    for (let i = 0, mw = w, mh = h; i < BLOOM_LEVELS; i++) {
      mw = Math.max(1, mw >> 1);
      mh = Math.max(1, mh >> 1);
      this.mips.push(d.createTexture({ size: [mw, mh], format: HDR, usage }));
    }
    const sampled = (layout: GPUBindGroupLayout, tex: GPUTexture): GPUBindGroup =>
      d.createBindGroup({ layout, entries: [{ binding: 0, resource: tex.createView() }, { binding: 1, resource: this.sampler }] });
    const downLayout = this.downPipeline.getBindGroupLayout(0);
    const prefilterLayout = this.prefilterPipeline.getBindGroupLayout(0);
    const upLayout = this.upPipeline.getBindGroupLayout(0);
    this.downBinds = this.mips.map((_, i) => (i === 0 ? sampled(prefilterLayout, this.sceneTex!) : sampled(downLayout, this.mips[i - 1])));
    // upBinds[i] samples mip i+1 while drawing into mip i
    this.upBinds = this.mips.slice(1).map((m) => sampled(upLayout, m));
    this.bindComposite();
  }

  /** For the development harness: what it needs to read textures back. */
  debug(): { device: GPUDevice; scene: GPUTexture | null } {
    return { device: this.device, scene: this.sceneTex };
  }

  /** False once the device is lost: nothing more will be drawn. */
  get alive(): boolean {
    return this.ok;
  }

  render(v: View): void {
    if (!this.ok || !this.sceneTex || !this.compositeBind) return;
    const d = this.device;
    const c = v.cfg;
    const u = this.uniforms;
    u.set([this.canvas.width, this.canvas.height, this.scale, v.time], 0);
    u.set([v.ballX, v.ballY, v.ballZ, v.ball ? 1 : 0], 4);
    u.set([v.ballStopped ? 1 : 0, v.ballPower, v.ballSurge, 0], 8);
    const playerOn = v.playerX > -500 ? 1 : 0;
    u.set([v.playerX, v.playerY, playerOn, 0], 12);
    u.set([v.enemyX, v.enemyY, v.enemy ? 1 : 0, 0], 16);
    const pf = ZONES.map((z) => flashAmount(v.playerFlash, z));
    const ef = ZONES.map((z) => flashAmount(v.enemyFlash, z));
    u.set([pf[0], pf[1], pf[2], pf[3], pf[4], 0, 0, 0], 20);
    u.set([ef[0], ef[1], ef[2], ef[3], ef[4], 0, 0, 0], 28);
    u.set([centreX(c), centreY(c), (c.right - c.left) / 2, (c.bottom - c.top) / 2], 36);
    d.queue.writeBuffer(this.uniformBuf, 0, u);

    const enc = d.createCommandEncoder();
    const pass = (view: GPUTextureView, pipeline: GPURenderPipeline, bind: GPUBindGroup, load: GPULoadOp = 'clear'): void => {
      const p = enc.beginRenderPass({ colorAttachments: [{ view, loadOp: load, storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }] });
      p.setPipeline(pipeline);
      p.setBindGroup(0, bind);
      p.draw(3);
      p.end();
    };
    pass(this.sceneTex.createView(), this.scenePipeline, this.sceneBind);
    for (let i = 0; i < this.mips.length; i++) pass(this.mips[i].createView(), i === 0 ? this.prefilterPipeline : this.downPipeline, this.downBinds[i]);
    for (let i = this.mips.length - 2; i >= 0; i--) pass(this.mips[i].createView(), this.upPipeline, this.upBinds[i], 'load');
    pass(this.context.getCurrentTexture().createView(), this.compositePipeline, this.compositeBind);
    d.queue.submit([enc.finish()]);
  }
}
