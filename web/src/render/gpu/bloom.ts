// Bloom: the bright parts of the scene, blurred down a chain of half-size
// textures and added back up it (post.wgsl: prefilter, down, up).

import { HDR, drawFullscreen, fullscreenPipeline } from './pass';

const LEVELS = 6;

export class Bloom {
  private prefilter: GPURenderPipeline;
  private down: GPURenderPipeline;
  private up: GPURenderPipeline;
  private mips: GPUTexture[] = [];
  private downBinds: GPUBindGroup[] = [];
  private upBinds: GPUBindGroup[] = [];

  constructor(private device: GPUDevice, post: GPUShaderModule, private sampler: GPUSampler) {
    this.prefilter = fullscreenPipeline(device, post, 'prefilter', HDR);
    this.down = fullscreenPipeline(device, post, 'down', HDR);
    this.up = fullscreenPipeline(device, post, 'up', HDR, true);
  }

  /** Build the chain for a scene texture. */
  resize(scene: GPUTexture): void {
    const d = this.device;
    for (const m of this.mips) m.destroy();
    this.mips = [];
    for (let i = 0, w = scene.width, h = scene.height; i < LEVELS; i++) {
      w = Math.max(1, w >> 1);
      h = Math.max(1, h >> 1);
      this.mips.push(d.createTexture({ size: [w, h], format: HDR, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING }));
    }
    const sampled = (layout: GPUBindGroupLayout, tex: GPUTexture): GPUBindGroup =>
      d.createBindGroup({ layout, entries: [{ binding: 0, resource: tex.createView() }, { binding: 1, resource: this.sampler }] });
    const downLayout = this.down.getBindGroupLayout(0);
    this.downBinds = this.mips.map((_, i) => (i === 0 ? sampled(this.prefilter.getBindGroupLayout(0), scene) : sampled(downLayout, this.mips[i - 1])));
    // upBinds[i] samples mip i+1 while drawing into mip i
    const upLayout = this.up.getBindGroupLayout(0);
    this.upBinds = this.mips.slice(1).map((m) => sampled(upLayout, m));
  }

  /** The finished bloom, half the scene's size. */
  get result(): GPUTexture {
    return this.mips[0];
  }

  /** `first` and `last` are the timestamp writes for the chain's two ends. */
  draw(enc: GPUCommandEncoder, first?: GPURenderPassTimestampWrites, last?: GPURenderPassTimestampWrites): void {
    const n = this.mips.length;
    for (let i = 0; i < n; i++) drawFullscreen(enc, this.mips[i].createView(), i === 0 ? this.prefilter : this.down, this.downBinds[i], 'clear', i === 0 ? first : undefined);
    for (let i = n - 2; i >= 0; i--) drawFullscreen(enc, this.mips[i].createView(), this.up, this.upBinds[i], 'load', i === 0 ? last : undefined);
  }
}
