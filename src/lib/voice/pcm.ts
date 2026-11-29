/**
 * PCM helpers for the Gemini Live WebSocket transport:
 * mic audio goes up as 16 kHz mono 16-bit little-endian PCM; model audio comes back as 24 kHz PCM.
 */

export const INPUT_SAMPLE_RATE = 16_000;
export const DEFAULT_OUTPUT_SAMPLE_RATE = 24_000;

/** Samples per uploaded chunk: 640 @ 16 kHz = 40 ms (low latency, modest message rate). */
export const CHUNK_SAMPLES = 640;

/**
 * AudioWorklet processor source: averages input frames into 16 kHz buckets (a simple low-pass that
 * avoids harsh aliasing) and posts Int16 chunks to the main thread. Shipped as a string and loaded from a
 * Blob URL, so it needs no separate static file.
 */
export const PCM_CAPTURE_WORKLET = `
class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / ${INPUT_SAMPLE_RATE};
    this.acc = 0; this.sum = 0; this.count = 0;
    this.out = new Int16Array(${CHUNK_SAMPLES}); this.n = 0;
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      this.sum += ch[i]; this.count++; this.acc += 1;
      if (this.acc >= this.ratio) {
        this.acc -= this.ratio;
        let s = this.sum / this.count; this.sum = 0; this.count = 0;
        s = s < -1 ? -1 : s > 1 ? 1 : s;
        this.out[this.n++] = s < 0 ? s * 0x8000 : s * 0x7fff;
        if (this.n === this.out.length) {
          this.port.postMessage(this.out.buffer, [this.out.buffer]);
          this.out = new Int16Array(${CHUNK_SAMPLES}); this.n = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor("pcm-capture", PcmCaptureProcessor);
`;

export function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

/** Decode base64 16-bit little-endian PCM into Float32 samples in [-1, 1). */
export function base64PcmToFloat32(b64: string): Float32Array<ArrayBuffer> {
  const binary = atob(b64);
  const n = binary.length >> 1;
  const out = new Float32Array(new ArrayBuffer(n * 4));
  for (let i = 0; i < n; i++) {
    const lo = binary.charCodeAt(i * 2);
    const hi = binary.charCodeAt(i * 2 + 1);
    let v = (hi << 8) | lo;
    if (v >= 0x8000) v -= 0x10000;
    out[i] = v / 0x8000;
  }
  return out;
}

/** Sample rate from a MIME type like "audio/pcm;rate=24000". */
export function pcmRateFromMime(mime: string | undefined): number {
  const m = /rate=(\d+)/.exec(mime ?? "");
  const rate = m ? Number(m[1]) : NaN;
  return Number.isFinite(rate) && rate >= 8000 && rate <= 96_000 ? rate : DEFAULT_OUTPUT_SAMPLE_RATE;
}
