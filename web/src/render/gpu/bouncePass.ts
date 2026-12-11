// Bounce light: three compute passes (bounce.wgsl) that fill the light map
// the scene samples. Built asynchronously: until the pipelines exist, or if
// they cannot be made, `ready` is false and the scene draws without it.

import { LAYERS, LH, LW } from './bounce';
import { HDR, shader } from './pass';
import bounceSrc from './bounce.wgsl?raw';

const SW = 16;
const SH = 12;

export class BouncePass {
  /** The map the scene samples: five layers, see bounce.ts. */
  readonly map: GPUTexture;
  ready = false;
  private steps: { pipeline: GPUComputePipeline; bind: GPUBindGroup; x: number; y: number }[] = [];
  /** The court the ring light was worked out for. */
  private court = '';

  constructor(d: GPUDevice, uniforms: GPUBuffer) {
    const store = GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING;
    // Development builds read the map back to check it against bounce.ts.
    this.map = d.createTexture({ size: [LW, LH, LAYERS], format: HDR, usage: store | (import.meta.env.DEV ? GPUTextureUsage.COPY_SRC : 0) });
    const rings = d.createTexture({ size: [LW, LH, LAYERS], format: HDR, usage: store });
    // Full floats: the sources are summed 960 at a time.
    const sources = d.createTexture({ size: [SW, SH, LAYERS], format: 'rgba32float', usage: store });
    const view = (t: GPUTexture): GPUTextureView => t.createView({ dimension: '2d-array' });

    d.pushErrorScope('validation');
    const module = shader(d, bounceSrc);
    const make = (entryPoint: string): Promise<GPUComputePipeline> => d.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint } });
    const pipelines = Promise.all([make('rings'), make('direct'), make('gather')]);
    const moduleError = d.popErrorScope();
    pipelines
      .then(async (p) => {
        // an error scope does not reach across an await: the bind groups get their own
        d.pushErrorScope('validation');
        const u = { binding: 0, resource: { buffer: uniforms } };
        const bind = (pipeline: GPUComputePipeline, entries: GPUBindGroupEntry[]): GPUBindGroup =>
          d.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [u, ...entries] });
        this.steps = [
          { pipeline: p[0], bind: bind(p[0], [{ binding: 1, resource: view(rings) }]), x: LW, y: LH },
          { pipeline: p[1], bind: bind(p[1], [{ binding: 2, resource: view(sources) }]), x: SW, y: SH },
          { pipeline: p[2], bind: bind(p[2], [{ binding: 3, resource: view(this.map) }, { binding: 4, resource: view(sources) }, { binding: 5, resource: view(rings) }]), x: LW, y: LH },
        ];
        const bindError = d.popErrorScope();
        const error = (await moduleError) ?? (await bindError);
        if (error) throw new Error(error.message);
        this.ready = true;
      })
      .catch((e) => {
        console.warn('Bounce light is off: its compute passes could not be built.', e);
        void module.getCompilationInfo().then((info) => info.messages.forEach((m) => console.warn(`bounce.wgsl ${m.lineNum}:${m.linePos} ${m.message}`)));
      });
  }

  /** Fill the map for the view now in the uniform block. `court` names the
   *  court's size: the ring light is worked out again only when it changes. */
  draw(enc: GPUCommandEncoder, court: string, timestampWrites?: GPUComputePassTimestampWrites): void {
    if (!this.ready) return;
    const pass = enc.beginComputePass({ timestampWrites });
    this.steps.forEach((s, i) => {
      if (i === 0 && court === this.court) return;
      pass.setPipeline(s.pipeline);
      pass.setBindGroup(0, s.bind);
      pass.dispatchWorkgroups(Math.ceil(s.x / 8), Math.ceil(s.y / 8), LAYERS);
    });
    this.court = court;
    pass.end();
  }
}
