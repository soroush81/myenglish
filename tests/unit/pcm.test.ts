import { describe, expect, it } from "vitest";
import { arrayBufferToBase64, base64PcmToFloat32, CHUNK_SAMPLES, PCM_CAPTURE_WORKLET, pcmRateFromMime } from "@/lib/voice/pcm";

/** Run the worklet source with minimal stand-ins for the AudioWorkletGlobalScope. */
function loadWorklet(sampleRate: number) {
  let Proc: new () => { process(i: Float32Array[][]): boolean; port: { postMessage(b: ArrayBuffer): void } } = null!;
  class AudioWorkletProcessor {
    port = { postMessage: (() => {}) as (b: ArrayBuffer) => void };
  }
  const registerProcessor = (_name: string, cls: typeof Proc) => {
    Proc = cls;
  };
  new Function("AudioWorkletProcessor", "registerProcessor", "sampleRate", PCM_CAPTURE_WORKLET)(AudioWorkletProcessor, registerProcessor, sampleRate);
  const proc = new Proc();
  const chunks: Int16Array[] = [];
  proc.port.postMessage = (b: ArrayBuffer) => chunks.push(new Int16Array(b));
  return { proc, chunks };
}

describe("PCM capture worklet", () => {
  it("downsamples 48 kHz input to 16 kHz Int16 chunks of 40 ms", () => {
    const { proc, chunks } = loadWorklet(48_000);
    // 0.1 s of a constant 0.5 signal at 48 kHz → 1600 samples at 16 kHz → 2 full chunks of 640.
    for (let i = 0; i < 4800 / 128; i++) proc.process([[new Float32Array(128).fill(0.5)]]);
    expect(chunks).toHaveLength(2);
    expect(chunks[0]).toHaveLength(CHUNK_SAMPLES);
    expect(chunks[0][10]).toBe(Math.floor(0.5 * 0x7fff));
  });

  it("clips out-of-range samples and handles negative values", () => {
    const { proc, chunks } = loadWorklet(16_000);
    for (let i = 0; i < 5; i++) proc.process([[new Float32Array(128).fill(-2)]]);
    expect(chunks[0][0]).toBe(-0x8000);
  });

  it("survives missing input", () => {
    const { proc } = loadWorklet(48_000);
    expect(proc.process([[]])).toBe(true);
  });
});

describe("PCM codecs", () => {
  it("round-trips Int16 PCM through base64", () => {
    const pcm = new Int16Array([0, 16384, -16384, 32767, -32768]);
    const f = base64PcmToFloat32(arrayBufferToBase64(pcm.buffer));
    expect(Array.from(f)).toEqual([0, 0.5, -0.5, 32767 / 32768, -1]);
  });

  it("encodes large buffers without stack overflow", () => {
    const big = new Uint8Array(200_000).fill(7);
    expect(atob(arrayBufferToBase64(big.buffer)).length).toBe(200_000);
  });

  it("reads the sample rate from the MIME type", () => {
    expect(pcmRateFromMime("audio/pcm;rate=24000")).toBe(24000);
    expect(pcmRateFromMime("audio/pcm")).toBe(24000);
    expect(pcmRateFromMime(undefined)).toBe(24000);
    expect(pcmRateFromMime("audio/pcm;rate=16000")).toBe(16000);
  });
});
