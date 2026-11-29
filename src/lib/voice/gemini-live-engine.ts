"use client";

import { GoogleGenAI, Modality, type LiveServerMessage, type Session } from "@google/genai/web";
import type { GeminiTokenResponse } from "./api-schemas";
import {
  EngineEmitter,
  VoiceApiError,
  type ConnectOptions,
  type ConnectResult,
  type EngineCloseReason,
  type Speaker,
  type VoiceEngine,
  type VoiceEngineEvent,
} from "./engine";
import { arrayBufferToBase64, base64PcmToFloat32, INPUT_SAMPLE_RATE, PCM_CAPTURE_WORKLET, pcmRateFromMime } from "./pcm";

type LiveClient = { live: { connect: GoogleGenAI["live"]["connect"] } };

export type GeminiEngineDeps = {
  audioContext: AudioContext;
  endpoint?: string;
  fetch?: typeof fetch;
  /** Builds the SDK client from an ephemeral token (overridable in tests). */
  createClient?: (token: string) => LiveClient;
};

/** Latest resumption handle per learning session, so a reconnect continues the same Gemini session. */
const resumeHandles = new Map<string, string>();
const workletLoaded = new WeakMap<AudioContext, Promise<void>>();

/**
 * Gemini Live over WebSocket (Google's official @google/genai web SDK) with a single-use ephemeral token.
 * The model + Alex's instructions are locked into the token server-side. Unlike WebRTC, audio is handled
 * here: mic → 16 kHz PCM chunks up; 24 kHz PCM down, scheduled gaplessly; flushed instantly on barge-in.
 */
export class GeminiLiveEngine implements VoiceEngine {
  readonly provider = "google-gemini-live";
  readonly simulated = false;

  private emitter = new EngineEmitter();
  private ctx: AudioContext;
  private session: Session | null = null;
  private learningSessionId: string | null = null;
  private micTrack: MediaStreamTrack | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private worklet: AudioWorkletNode | null = null;
  private sink: GainNode | null = null;
  private out: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private levelTimer: ReturnType<typeof setInterval> | null = null;
  private playhead = 0;
  private sources = new Set<AudioBufferSourceNode>();
  private muted = false;
  private open = false;
  private closing = false;
  private closedEmitted = false;
  private t0 = 0;
  private seq = 0;
  private current: Partial<Record<Speaker, { id: string; text: string; startMs: number }>> = {};

  constructor(private readonly deps: GeminiEngineDeps) {
    this.ctx = deps.audioContext;
  }

  subscribe(listener: (e: VoiceEngineEvent) => void) {
    return this.emitter.subscribe(listener);
  }

  async connect({ mic, learningSessionId, history, signal }: ConnectOptions): Promise<ConnectResult> {
    const track = mic.getAudioTracks()[0];
    if (!track) throw new VoiceApiError("no_microphone", "No microphone track available.", 0);
    this.micTrack = track;
    this.t0 = performance.now();

    const fetchImpl = this.deps.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
    const res = await fetchImpl(this.deps.endpoint ?? "/api/voice/gemini-token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        learningSessionId,
        history,
        resumeHandle: learningSessionId ? resumeHandles.get(learningSessionId) : undefined,
      }),
      signal,
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      throw new VoiceApiError(body?.error?.code ?? "http_error", body?.error?.message ?? `Server error (${res.status})`, res.status);
    }
    const info = body as GeminiTokenResponse;
    this.learningSessionId = info.learningSessionId;

    const client = this.deps.createClient?.(info.token) ?? new GoogleGenAI({ apiKey: info.token, httpOptions: { apiVersion: "v1alpha" } });

    let resolveSetup!: () => void;
    let rejectSetup!: (e: Error) => void;
    const setup = new Promise<void>((res2, rej) => {
      resolveSetup = res2;
      rejectSetup = rej;
    });
    const timeout = setTimeout(() => rejectSetup(new VoiceApiError("gemini_setup_timeout", "Gemini didn't respond in time. Try again.", 0)), 15_000);

    try {
      this.session = await client.live.connect({
        model: info.model,
        // Locked server-side in the token; repeated here only as the request shape.
        config: { responseModalities: [Modality.AUDIO] },
        callbacks: {
          onmessage: (m: LiveServerMessage) => {
            if (m.setupComplete) {
              this.open = true;
              resolveSetup();
            }
            this.onMessage(m);
          },
          onerror: () => {
            if (!this.open) rejectSetup(new VoiceApiError("gemini_connect_failed", "Couldn't connect to Gemini. Check your network and try again.", 0));
          },
          onclose: (e: CloseEvent) => {
            if (!this.open) {
              rejectSetup(new VoiceApiError("gemini_connect_failed", closeMessage(e), 0));
              return;
            }
            this.open = false;
            if (!this.closing) this.dropped();
          },
        },
      });
      await setup;
    } catch (err) {
      this.teardown();
      throw err instanceof VoiceApiError ? err : new VoiceApiError("gemini_connect_failed", "Couldn't connect to Gemini. Check your network and try again.", 0);
    } finally {
      clearTimeout(timeout);
    }

    await this.startAudio(mic);
    return {
      learningSessionId: info.learningSessionId,
      maxSessionSeconds: info.maxSessionSeconds,
      topicLabel: info.topic.category,
      model: info.model,
    };
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (this.micTrack) this.micTrack.enabled = !muted;
    if (muted && this.open) {
      try {
        // Tells Gemini's voice detection the user stopped, so a half-sentence isn't left hanging.
        this.session?.sendRealtimeInput({ audioStreamEnd: true });
      } catch {
        /* socket closing */
      }
    }
  }

  async close() {
    if (this.closing) return;
    this.closing = true;
    this.finalize("user");
    this.finalize("coach");
    try {
      this.session?.close();
    } catch {
      /* already closed */
    }
    this.teardown();
    if (this.learningSessionId) resumeHandles.delete(this.learningSessionId);
    this.emitClosed("local");
  }

  // ── incoming ──
  private onMessage(m: LiveServerMessage) {
    const upd = m.sessionResumptionUpdate;
    if (upd?.resumable && upd.newHandle && this.learningSessionId) resumeHandles.set(this.learningSessionId, upd.newHandle);

    const sc = m.serverContent;
    if (sc) {
      if (sc.interrupted) {
        // Barge-in: the learner started talking. Stop Alex immediately.
        this.stopPlayback();
        this.finalize("coach");
      }
      for (const part of sc.modelTurn?.parts ?? []) {
        const d = part.inlineData;
        if (d?.data && (d.mimeType ?? "").startsWith("audio/pcm")) this.play(d.data, pcmRateFromMime(d.mimeType));
      }
      if (sc.inputTranscription?.text) this.append("user", sc.inputTranscription.text);
      if (sc.outputTranscription?.text) this.append("coach", sc.outputTranscription.text);
      if (sc.turnComplete || sc.generationComplete) this.finalize("coach");
    }

    if (m.goAway) {
      // The server will end this connection soon (connection time limit). Reconnect now with the resumption handle.
      this.dropped();
    }
  }

  private append(speaker: Speaker, text: string) {
    const other: Speaker = speaker === "user" ? "coach" : "user";
    if (this.current[other]) this.finalize(other);
    const now = Math.round(performance.now() - this.t0);
    const cur = (this.current[speaker] ??= { id: `${speaker[0]}${++this.seq}`, text: "", startMs: now });
    cur.text += text;
    this.emitter.emit({ type: "transcript", segment: { id: cur.id, speaker, text: cur.text, startMs: cur.startMs, endMs: now, final: false } });
  }

  private finalize(speaker: Speaker) {
    const cur = this.current[speaker];
    if (!cur) return;
    this.current[speaker] = undefined;
    const now = Math.round(performance.now() - this.t0);
    this.emitter.emit({ type: "transcript", segment: { id: cur.id, speaker, text: cur.text, startMs: cur.startMs, endMs: now, final: true } });
  }

  private dropped() {
    if (this.closedEmitted) return;
    this.finalize("user");
    this.finalize("coach");
    this.closing = true;
    try {
      this.session?.close();
    } catch {
      /* ignore */
    }
    this.teardown();
    this.emitClosed("connection_lost");
  }

  // ── audio ──
  private async startAudio(mic: MediaStream) {
    const ctx = this.ctx;
    if (ctx.state === "suspended") await ctx.resume().catch(() => {});

    // Output chain: sources → out gain → analyser (level) → speakers.
    this.out = ctx.createGain();
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 512;
    this.out.connect(this.analyser);
    this.analyser.connect(ctx.destination);
    const data = new Uint8Array(new ArrayBuffer(this.analyser.fftSize));
    this.levelTimer = setInterval(() => {
      if (!this.analyser) return;
      this.analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) {
        const v = (data[i] - 128) / 128;
        sum += v * v;
      }
      this.emitter.emit({ type: "coach-level", level: Math.min(1, Math.sqrt(sum / data.length) * 4) });
    }, 66);

    // Input chain: mic → PCM worklet (→ silent sink so the graph keeps pulling) → WebSocket.
    let loaded = workletLoaded.get(ctx);
    if (!loaded) {
      const url = URL.createObjectURL(new Blob([PCM_CAPTURE_WORKLET], { type: "text/javascript" }));
      loaded = ctx.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
      workletLoaded.set(ctx, loaded);
    }
    await loaded;
    this.micSource = ctx.createMediaStreamSource(mic);
    this.worklet = new AudioWorkletNode(ctx, "pcm-capture");
    this.sink = ctx.createGain();
    this.sink.gain.value = 0;
    this.micSource.connect(this.worklet);
    this.worklet.connect(this.sink);
    this.sink.connect(ctx.destination);
    this.worklet.port.onmessage = (e: MessageEvent<ArrayBuffer>) => {
      if (!this.open || this.muted || !this.session) return;
      try {
        this.session.sendRealtimeInput({ audio: { data: arrayBufferToBase64(e.data), mimeType: `audio/pcm;rate=${INPUT_SAMPLE_RATE}` } });
      } catch {
        /* socket closing; reconnect logic handles it */
      }
    };
  }

  private play(b64: string, rate: number) {
    if (!this.out) return;
    const samples = base64PcmToFloat32(b64);
    if (samples.length === 0) return;
    const buffer = this.ctx.createBuffer(1, samples.length, rate);
    buffer.copyToChannel(samples, 0);
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.out);
    const startAt = Math.max(this.ctx.currentTime + 0.03, this.playhead);
    src.start(startAt);
    this.playhead = startAt + buffer.duration;
    if (this.sources.size === 0) this.emitter.emit({ type: "coach-speaking", speaking: true });
    this.sources.add(src);
    src.onended = () => {
      this.sources.delete(src);
      if (this.sources.size === 0) this.emitter.emit({ type: "coach-speaking", speaking: false });
    };
  }

  private stopPlayback() {
    for (const s of this.sources) {
      s.onended = null;
      try {
        s.stop();
      } catch {
        /* not started */
      }
    }
    if (this.sources.size) this.emitter.emit({ type: "coach-speaking", speaking: false });
    this.sources.clear();
    this.playhead = 0;
  }

  private teardown() {
    this.open = false;
    this.stopPlayback();
    if (this.levelTimer) clearInterval(this.levelTimer);
    this.levelTimer = null;
    for (const n of [this.micSource, this.worklet, this.sink, this.out, this.analyser]) {
      try {
        n?.disconnect();
      } catch {
        /* ignore */
      }
    }
    if (this.worklet) this.worklet.port.onmessage = null;
    this.micSource = this.worklet = this.sink = this.out = this.analyser = null;
  }

  private emitClosed(reason: EngineCloseReason) {
    if (this.closedEmitted) return;
    this.closedEmitted = true;
    this.emitter.emit({ type: "closed", reason });
  }
}

function closeMessage(e: CloseEvent): string {
  const reason = e.reason || "";
  if (/quota|exhausted|rate/i.test(reason)) return "Gemini's free-tier limit was reached. Wait a bit (or try again tomorrow).";
  if (/expired|token/i.test(reason)) return "The session token expired before connecting. Try again.";
  if (/location|region|country|not supported/i.test(reason)) return "The Gemini API isn't available in your region.";
  return reason ? `Gemini closed the connection: ${reason.slice(0, 160)}` : "Couldn't connect to Gemini. Try again.";
}
