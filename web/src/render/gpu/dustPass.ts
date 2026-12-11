// Draws the dust motes of dust.ts into the scene texture, one soft dot each.

import { MAX_MOTES, MOTE_FLOATS } from './dust';
import dustSrc from './dust.wgsl?raw';
import { HDR, shader } from './pass';

export class DustPass {
  private pipeline: GPURenderPipeline;
  private bind: GPUBindGroup;
  private motes: GPUBuffer;

  constructor(private device: GPUDevice, uniforms: GPUBuffer) {
    const module = shader(device, dustSrc);
    this.pipeline = device.createRenderPipeline({
      layout: 'auto',
      vertex: {
        module,
        entryPoint: 'dvs',
        buffers: [{
          arrayStride: MOTE_FLOATS * 4,
          stepMode: 'instance',
          attributes: [
            { shaderLocation: 0, offset: 0, format: 'float32x4' },
            { shaderLocation: 1, offset: 16, format: 'float32x4' },
          ],
        }],
      },
      fragment: { module, entryPoint: 'dfs', targets: [{ format: HDR, blend: { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } } }] },
      primitive: { topology: 'triangle-strip' },
    });
    this.bind = device.createBindGroup({ layout: this.pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: uniforms } }] });
    this.motes = device.createBuffer({ size: MAX_MOTES * MOTE_FLOATS * 4, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
  }

  /** Add `count` motes from `data` on top of what `target` already holds. */
  draw(enc: GPUCommandEncoder, target: GPUTextureView, data: Float32Array<ArrayBuffer>, count: number): void {
    if (count <= 0) return;
    this.device.queue.writeBuffer(this.motes, 0, data, 0, count * MOTE_FLOATS);
    const p = enc.beginRenderPass({ colorAttachments: [{ view: target, loadOp: 'load', storeOp: 'store' }] });
    p.setPipeline(this.pipeline);
    p.setBindGroup(0, this.bind);
    p.setVertexBuffer(0, this.motes);
    p.draw(4, count);
    p.end();
  }
}
