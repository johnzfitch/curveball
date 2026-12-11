// The court, ball and paddles: scene.wgsl ray cast into the HDR scene texture.

import { HDR, drawFullscreen, fullscreenPipeline, shader } from './pass';
import sceneSrc from './scene.wgsl?raw';

export class ScenePass {
  private pipeline: GPURenderPipeline;
  private bind: GPUBindGroup;

  constructor(device: GPUDevice, uniforms: GPUBuffer, lightMap: GPUTexture, sampler: GPUSampler) {
    this.pipeline = fullscreenPipeline(device, shader(device, sceneSrc), 'fs', HDR);
    this.bind = device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: uniforms } },
        { binding: 1, resource: lightMap.createView({ dimension: '2d-array' }) },
        { binding: 2, resource: sampler },
      ],
    });
  }

  draw(enc: GPUCommandEncoder, target: GPUTextureView, timestampWrites?: GPURenderPassTimestampWrites): void {
    drawFullscreen(enc, target, this.pipeline, this.bind, 'clear', timestampWrites);
  }
}
