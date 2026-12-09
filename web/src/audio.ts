// The five original samples (padding already trimmed at build time).

export type SoundName = 'wallBounce1' | 'wallBounce2' | 'pPaddleBounce' | 'ePaddleBounce' | 'missSound';
const NAMES: SoundName[] = ['wallBounce1', 'wallBounce2', 'pPaddleBounce', 'ePaddleBounce', 'missSound'];

export class Audio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private buffers = new Map<SoundName, AudioBuffer>();
  private raw = new Map<SoundName, ArrayBuffer>();
  muted = false;

  constructor() {
    for (const n of NAMES) {
      fetch(`sounds/${n}.wav`)
        .then((r) => r.arrayBuffer())
        .then((b) => {
          this.raw.set(n, b);
          this.decode(n);
        })
        .catch(() => {});
    }
  }

  /** Browsers only start audio from a user gesture; call from one. */
  unlock(): void {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor({ latencyHint: 'interactive' });
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.8; // globalSound.setVolume(80)
      this.master.connect(this.ctx.destination);
      for (const n of NAMES) this.decode(n);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  private decode(n: SoundName): void {
    const raw = this.raw.get(n);
    if (!this.ctx || !raw || this.buffers.has(n)) return;
    void this.ctx.decodeAudioData(raw.slice(0)).then((buf) => this.buffers.set(n, buf));
  }

  /** pan: -1 left .. 1 right. */
  play(n: SoundName, pan = 0): void {
    const buf = this.buffers.get(n);
    if (!this.ctx || !this.master || !buf || this.muted) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    if (pan !== 0 && typeof this.ctx.createStereoPanner === 'function') {
      const p = this.ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      src.connect(p).connect(this.master);
    } else {
      src.connect(this.master);
    }
    src.start();
  }
}
