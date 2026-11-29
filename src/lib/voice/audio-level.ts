"use client";

/**
 * Real-time audio level (0..1) of a MediaStream via the Web Audio API. Used for the "you're speaking" and
 * "Alex is speaking" indicators. These are measured levels, not guesses.
 */
export class AudioLevelMeter {
  private ctx: AudioContext;
  private analyser: AnalyserNode;
  private source: MediaStreamAudioSourceNode;
  private data: Uint8Array<ArrayBuffer>;
  private raf = 0;
  private stopped = false;

  constructor(stream: MediaStream, onLevel: (level: number) => void, ctx?: AudioContext) {
    this.ctx = ctx ?? new AudioContext();
    this.source = this.ctx.createMediaStreamSource(stream);
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 512;
    this.analyser.smoothingTimeConstant = 0.6;
    this.source.connect(this.analyser);
    this.data = new Uint8Array(new ArrayBuffer(this.analyser.fftSize));
    let last = 0;
    const tick = (t: number) => {
      if (this.stopped) return;
      if (t - last > 66) {
        // ~15 updates per second is enough for UI and cheap on phones.
        last = t;
        this.analyser.getByteTimeDomainData(this.data);
        let sum = 0;
        for (let i = 0; i < this.data.length; i++) {
          const v = (this.data[i] - 128) / 128;
          sum += v * v;
        }
        onLevel(Math.min(1, Math.sqrt(sum / this.data.length) * 4));
      }
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
    if (this.ctx.state === "suspended") void this.ctx.resume().catch(() => {});
  }

  stop() {
    this.stopped = true;
    cancelAnimationFrame(this.raf);
    try {
      this.source.disconnect();
    } catch {
      /* ignore */
    }
  }
}

/** Speaking threshold for normalized RMS levels. */
export const SPEAKING_LEVEL = 0.08;
