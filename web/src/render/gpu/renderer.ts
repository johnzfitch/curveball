// WebGPU renderer: ray-cast tunnel lit by the ball, glass paddles, HDR with
// bloom. It draws from the same View as the classic renderer and never feeds
// anything back into the sim. This file owns the device, the canvas and the
// order of the passes; each pass has its own file.

import type { Renderer, View } from '../../view';
import { Bloom } from './bloom';
import { BouncePass } from './bouncePass';
import { Composite } from './composite';
import { Dust } from './dust';
import { DustPass } from './dustPass';
import { type Effects, NO_EFFECTS, packEffects } from './effects';
import { HDR, shader } from './pass';
import postSrc from './post.wgsl?raw';
import { ScenePass } from './scenePass';
import { PassTimer } from './timing';
import { UNIFORM_FLOATS, packView } from './uniforms';

export class GpuRenderer implements Renderer {
  private scenePass!: ScenePass;
  private bloom!: Bloom;
  private composite!: Composite;
  private sdrFormat: GPUTextureFormat;
  /** True while the canvas is in HDR (extended range) mode. */
  hdr = false;
  private uniforms = new Float32Array(UNIFORM_FLOATS);
  private uniformBuf!: GPUBuffer;
  /** Optional effects and their strengths; all off unless something sets them. */
  effects: Effects = { ...NO_EFFECTS };
  private bouncePass!: BouncePass;
  readonly dust = new Dust();
  private dustPass!: DustPass;
  private sceneTex: GPUTexture | null = null;
  private scale = 1;
  private ok = true;
  /** GPU time per pass. Null where the browser does not offer timestamp queries. */
  timer: PassTimer | null = null;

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
      // Timestamp queries measure each pass; without them only frame intervals are known.
      const device = await (adapter.features.has('timestamp-query')
        ? adapter.requestDevice({ requiredFeatures: ['timestamp-query'] }).catch(() => adapter.requestDevice())
        : adapter.requestDevice());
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
    const post = shader(d, postSrc);
    const sampler = d.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
    this.uniformBuf = d.createBuffer({ size: this.uniforms.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.bouncePass = new BouncePass(d, this.uniformBuf);
    this.scenePass = new ScenePass(d, this.uniformBuf, this.bouncePass.map, sampler);
    this.dustPass = new DustPass(d, this.uniformBuf);
    this.bloom = new Bloom(d, post, sampler);
    // The canvas format is not an -srgb one, so the shader encodes.
    this.composite = new Composite(d, post, sampler, this.format);
    this.timer = PassTimer.create(d, ['bounce', 'scene', 'bloom', 'composite']);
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
    this.composite.configure(this.format, this.hdr);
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
    // Development builds read the scene back to measure it.
    const usage = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | (import.meta.env.DEV ? GPUTextureUsage.COPY_SRC : 0);
    this.sceneTex = d.createTexture({ size: [w, h], format: HDR, usage });
    this.bloom.resize(this.sceneTex);
    this.composite.setInputs(this.sceneTex, this.bloom.result);
  }

  /** For the development harness: what it needs to read textures back. */
  debug(): { device: GPUDevice; scene: GPUTexture | null; lightMap: GPUTexture; bounceReady: boolean } {
    return { device: this.device, scene: this.sceneTex, lightMap: this.bouncePass.map, bounceReady: this.bouncePass.ready };
  }

  /** False once the device is lost: nothing more will be drawn. */
  get alive(): boolean {
    return this.ok;
  }

  render(v: View): void {
    if (!this.ok || !this.sceneTex || !this.composite.ready) return;
    const d = this.device;
    packView(this.uniforms, v, this.canvas.width, this.canvas.height, this.scale, this.effects.flashGain, this.effects.flashTicks);
    // no bounce light until its compute passes exist
    const bounce = this.bouncePass.ready && this.effects.bounce > 0;
    packEffects(this.uniforms, bounce ? this.effects : { ...this.effects, bounce: 0 });
    d.queue.writeBuffer(this.uniformBuf, 0, this.uniforms);

    const t = this.timer?.frame() ? this.timer : null;
    const enc = d.createCommandEncoder();
    const sceneView = this.sceneTex.createView();
    if (bounce) this.bouncePass.draw(enc, `${this.uniforms[38]}x${this.uniforms[39]}`, t?.whole('bounce'));
    this.scenePass.draw(enc, sceneView, t?.whole('scene'));
    if (this.effects.dust > 0) this.dustPass.draw(enc, sceneView, this.dust.out, this.dust.update(v, this.effects));
    this.bloom.draw(enc, t?.start('bloom'), t?.end('bloom'));
    this.composite.draw(enc, this.context.getCurrentTexture().createView(), t?.whole('composite'));
    t?.resolve(enc);
    d.queue.submit([enc.finish()]);
    t?.submitted();
  }
}
