// What the full-screen passes share.

import commonSrc from './common.wgsl?raw';

/** The intermediate format: linear light, values above 1 kept for bloom. */
export const HDR: GPUTextureFormat = 'rgba16float';

/** A shader module with common.wgsl in front of its own source. */
export function shader(device: GPUDevice, source: string): GPUShaderModule {
  return device.createShaderModule({ code: commonSrc + '\n' + source });
}

/** A pipeline that runs one fragment entry point over the whole target. */
export function fullscreenPipeline(device: GPUDevice, module: GPUShaderModule, entry: string, format: GPUTextureFormat, additive = false): GPURenderPipeline {
  return device.createRenderPipeline({
    layout: 'auto',
    vertex: { module, entryPoint: 'vs' },
    fragment: {
      module,
      entryPoint: entry,
      targets: [additive ? { format, blend: { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: { srcFactor: 'one', dstFactor: 'one' } } } : { format }],
    },
    primitive: { topology: 'triangle-list' },
  });
}

/** Draw one full-screen pass. `load` keeps what the target already holds. */
export function drawFullscreen(
  enc: GPUCommandEncoder,
  target: GPUTextureView,
  pipeline: GPURenderPipeline,
  bind: GPUBindGroup,
  load: GPULoadOp = 'clear',
  timestampWrites?: GPURenderPassTimestampWrites,
): void {
  const p = enc.beginRenderPass({
    colorAttachments: [{ view: target, loadOp: load, storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }],
    timestampWrites,
  });
  p.setPipeline(pipeline);
  p.setBindGroup(0, bind);
  p.draw(3);
  p.end();
}
