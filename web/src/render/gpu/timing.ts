// GPU time per pass, from timestamp queries. This is the measuring half of
// self-tuning: later the quality governor reads these numbers.
//
// A span is a named stretch of passes. It costs nothing until `active` is
// set; then each measured frame writes two timestamps per span, and the
// result comes back a frame or more later, when its buffer has been mapped.

export class PassTimer {
  /** Milliseconds per span, averaged over about the last 60 measured frames.
   *  A span is missing until its first reading arrives. */
  readonly ms: Record<string, number> = {};
  /** Set to start measuring. */
  active = false;
  /** Called with each frame's raw readings, when wanted. */
  onSample: ((ms: Record<string, number>) => void) | null = null;

  private set: GPUQuerySet;
  private resolved: GPUBuffer;
  private free: GPUBuffer[] = [];
  private pending: GPUBuffer | null = null;
  private measuring = false;

  /** Null where the device was not given the `timestamp-query` feature. */
  static create(device: GPUDevice, spans: string[]): PassTimer | null {
    return device.features.has('timestamp-query') ? new PassTimer(device, spans) : null;
  }

  private constructor(device: GPUDevice, private spans: string[]) {
    const bytes = spans.length * 16;
    this.set = device.createQuerySet({ type: 'timestamp', count: spans.length * 2 });
    this.resolved = device.createBuffer({ size: bytes, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC });
    // Two read-back buffers: when both are still on their way back, that
    // frame is simply not measured.
    for (let i = 0; i < 2; i++) this.free.push(device.createBuffer({ size: bytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }));
  }

  /** Call first in a frame. True when this frame will be measured. */
  frame(): boolean {
    this.measuring = this.active && this.free.length > 0;
    return this.measuring;
  }

  private index(span: string): number {
    const i = this.spans.indexOf(span);
    if (i < 0) throw new Error(`no timing span called ${span}`);
    return i * 2;
  }

  /** Timestamp writes for a span that is a single pass. */
  whole(span: string): GPURenderPassTimestampWrites | undefined {
    if (!this.measuring) return undefined;
    const i = this.index(span);
    return { querySet: this.set, beginningOfPassWriteIndex: i, endOfPassWriteIndex: i + 1 };
  }

  /** For the first pass of a span of several passes. */
  start(span: string): GPURenderPassTimestampWrites | undefined {
    return this.measuring ? { querySet: this.set, beginningOfPassWriteIndex: this.index(span) } : undefined;
  }

  /** For the last pass of a span of several passes. */
  end(span: string): GPURenderPassTimestampWrites | undefined {
    return this.measuring ? { querySet: this.set, endOfPassWriteIndex: this.index(span) + 1 } : undefined;
  }

  /** Call after the last pass, before the encoder is finished. */
  resolve(enc: GPUCommandEncoder): void {
    if (!this.measuring) return;
    this.pending = this.free.pop()!;
    enc.resolveQuerySet(this.set, 0, this.spans.length * 2, this.resolved, 0);
    enc.copyBufferToBuffer(this.resolved, 0, this.pending, 0, this.resolved.size);
  }

  /** Call after the frame's commands are submitted. */
  submitted(): void {
    const buf = this.pending;
    if (!buf) return;
    this.pending = null;
    buf.mapAsync(GPUMapMode.READ).then(
      () => {
        const t = new BigInt64Array(buf.getMappedRange());
        const sample: Record<string, number> = {};
        this.spans.forEach((name, i) => {
          const ms = Number(t[i * 2 + 1] - t[i * 2]) / 1e6;
          // A clock that ran backwards says nothing. Zero is kept: a browser
          // that rounds its timestamps reports short passes as zero or one
          // step, and only the mix of the two averages out to the truth.
          if (!(ms >= 0)) return;
          sample[name] = ms;
          this.ms[name] = name in this.ms ? this.ms[name] + (ms - this.ms[name]) / 60 : ms;
        });
        buf.unmap();
        this.free.push(buf);
        this.onSample?.(sample);
      },
      () => {
        // The device went away mid-read: nothing to report, nothing to reuse.
      },
    );
  }
}
