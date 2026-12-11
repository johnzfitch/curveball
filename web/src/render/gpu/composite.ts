// The last pass, onto the canvas: scene plus bloom, tone map, vignette, a
// touch of chromatic aberration, dither (post.wgsl: composite).

import { drawFullscreen, fullscreenPipeline } from './pass';

/** In HDR, the brightest parts go up to (1 + this) times SDR white. */
const HDR_BOOST = 1.5;

export class Composite {
  private pipelines = new Map<GPUTextureFormat, GPURenderPipeline>();
  private pipeline!: GPURenderPipeline;
  private params: GPUBuffer;
  private bind: GPUBindGroup | null = null;
  private inputs: [GPUTexture, GPUTexture] | null = null;

  constructor(private device: GPUDevice, private post: GPUShaderModule, private sampler: GPUSampler, format: GPUTextureFormat) {
    this.params = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.configure(format, false);
  }

  /** Match the canvas: its format, and whether it shows brighter than white. */
  configure(format: GPUTextureFormat, hdr: boolean): void {
    let p = this.pipelines.get(format);
    if (!p) this.pipelines.set(format, (p = fullscreenPipeline(this.device, this.post, 'composite', format)));
    this.pipeline = p;
    // bloom strength; sRGB-encode in the shader unless the format does it; HDR highlight boost
    const encode = format.endsWith('-srgb') ? 0 : 1;
    this.device.queue.writeBuffer(this.params, 0, new Float32Array([0.3, encode, hdr ? HDR_BOOST : 0, 0]));
    if (this.inputs) this.setInputs(...this.inputs);
  }

  setInputs(scene: GPUTexture, bloom: GPUTexture): void {
    this.inputs = [scene, bloom];
    this.bind = this.device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: scene.createView() },
        { binding: 1, resource: this.sampler },
        { binding: 2, resource: bloom.createView() },
        { binding: 3, resource: { buffer: this.params } },
      ],
    });
  }

  get ready(): boolean {
    return this.bind !== null;
  }

  draw(enc: GPUCommandEncoder, target: GPUTextureView, timestampWrites?: GPURenderPassTimestampWrites): void {
    drawFullscreen(enc, target, this.pipeline, this.bind!, 'clear', timestampWrites);
  }
}
