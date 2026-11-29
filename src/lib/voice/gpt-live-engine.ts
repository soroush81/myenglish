"use client";

import { TranscriptGrouper } from "openai/helpers/live";
import { OpenAILiveWebRTC } from "openai/live/webrtc";
import type { CreateVoiceSessionResponse } from "./api-schemas";
import {
  EngineEmitter,
  VoiceApiError,
  type ConnectOptions,
  type ConnectResult,
  type EngineCloseReason,
  type VoiceEngine,
  type VoiceEngineEvent,
} from "./engine";

type Fetch = typeof fetch;

/**
 * GPT-Live over WebRTC using OpenAI's official browser helper.
 * Audio flows browser ⇄ OpenAI directly; only the SDP offer/answer goes through our server.
 * Turn-taking and barge-in (interrupting Alex) are handled natively by the Live model.
 */
export class GptLiveEngine implements VoiceEngine {
  readonly provider = "openai-gpt-live";
  readonly simulated = false;

  private emitter = new EngineEmitter();
  private conn: OpenAILiveWebRTC | null = null;
  private grouper: TranscriptGrouper | null = null;
  private micTrack: MediaStreamTrack | null = null;
  private closing = false;
  private closedEmitted = false;
  private sessionClosed: Promise<void> | null = null;
  private resolveSessionClosed: (() => void) | null = null;

  constructor(
    private readonly endpoint = "/api/voice/session",
    private readonly fetchImpl: Fetch = (...args) => fetch(...args),
  ) {}

  subscribe(listener: (e: VoiceEngineEvent) => void) {
    return this.emitter.subscribe(listener);
  }

  async connect({ mic, learningSessionId, history, signal }: ConnectOptions): Promise<ConnectResult> {
    const track = mic.getAudioTracks()[0];
    if (!track) throw new VoiceApiError("no_microphone", "No microphone track available.", 0);
    this.micTrack = track;

    const conn = new OpenAILiveWebRTC();
    this.conn = conn;
    conn.peerConnection.addTrack(track, mic);
    conn.peerConnection.addEventListener("track", (e: RTCTrackEvent) => {
      const stream = e.streams[0] ?? new MediaStream([e.track]);
      this.emit({ type: "remote-audio", stream });
    });

    const grouper = new TranscriptGrouper();
    this.grouper = grouper;
    grouper.on("segment.updated", (s) =>
      this.emit({ type: "transcript", segment: { id: s.id, speaker: s.speaker === "assistant" ? "coach" : "user", text: s.text, startMs: s.startMs, endMs: s.endMs, final: false } }),
    );
    grouper.on("segment.closed", ({ segment: s }) =>
      this.emit({ type: "transcript", segment: { id: s.id, speaker: s.speaker === "assistant" ? "coach" : "user", text: s.text, startMs: s.startMs, endMs: s.endMs, final: true } }),
    );

    this.sessionClosed = new Promise((resolve) => (this.resolveSessionClosed = resolve));

    // Subscribe before connecting so initial server events are observed.
    conn.onEvent((event) => {
      try {
        grouper.push(event);
      } catch {
        /* grouper already closed */
      }
      switch (event.type) {
        case "session.usage.updated":
          this.emit({ type: "usage", seconds: event.usage.seconds });
          break;
        case "session.closed":
          this.emit({ type: "usage", seconds: event.usage.seconds });
          this.resolveSessionClosed?.();
          this.emitClosed(mapCloseReason(event.reason, this.closing));
          break;
        case "error":
          // API errors are protocol data; the session usually continues.
          this.emit({ type: "error", code: event.error.code ?? event.error.type, message: event.error.message, fatal: false });
          break;
      }
    });
    conn.onConnectionEvent((event) => {
      if (event.type === "closed" && !this.closing) {
        // Finalize any half-delivered transcript before reporting the drop.
        try {
          this.grouper?.close();
        } catch {
          /* already closed */
        }
        this.emitClosed(event.reason === "local" ? "local" : "connection_lost");
      } else if (event.type === "error" && event.fatal && !this.closing) {
        this.emit({ type: "error", code: event.error.code, message: "The voice connection failed.", fatal: true });
      }
    });

    let session: CreateVoiceSessionResponse | null = null;
    let apiError: VoiceApiError | null = null;
    try {
      await conn.connect({
        timeoutMs: 30_000,
        signal,
        exchangeSdp: async (offer, { signal: exchangeSignal }) => {
          const res = await this.fetchImpl(this.endpoint, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ sdp: offer, learningSessionId, history }),
            signal: exchangeSignal,
          });
          const body = await res.json().catch(() => null);
          if (!res.ok) {
            apiError = new VoiceApiError(body?.error?.code ?? "http_error", body?.error?.message ?? `Server error (${res.status})`, res.status);
            throw apiError;
          }
          session = body as CreateVoiceSessionResponse;
          return session.sdp;
        },
      });
    } catch (err) {
      this.teardown();
      if (apiError) throw apiError;
      if (err instanceof VoiceApiError) throw err;
      throw new VoiceApiError("webrtc_failed", "Couldn't establish the audio connection. Check your network and try again.", 0);
    }

    const s = session as CreateVoiceSessionResponse | null;
    return {
      learningSessionId: s?.learningSessionId ?? null,
      maxSessionSeconds: s?.maxSessionSeconds ?? 20 * 60,
      topicLabel: s?.topic.category ?? null,
      model: s?.model ?? null,
    };
  }

  setMuted(muted: boolean) {
    // Disabling the track guarantees no audio leaves the device; the event tells the model explicitly.
    if (this.micTrack) this.micTrack.enabled = !muted;
    try {
      this.conn?.send({ type: muted ? "session.input_audio.mute" : "session.input_audio.unmute" });
    } catch {
      /* data channel not open: track state already enforces mute */
    }
  }

  async close() {
    if (this.closing) return;
    this.closing = true;
    const conn = this.conn;
    if (conn && conn.state === "connected") {
      try {
        conn.send({ type: "session.close" });
        // Wait briefly for session.closed (final usage), then close regardless.
        await Promise.race([this.sessionClosed, new Promise((r) => setTimeout(r, 1500))]);
      } catch {
        /* ignore */
      }
    }
    this.teardown();
    this.emitClosed("local");
  }

  private teardown() {
    try {
      this.grouper?.close();
    } catch {
      /* ignore */
    }
    this.conn?.close();
  }

  private emitClosed(reason: EngineCloseReason) {
    if (this.closedEmitted) return;
    this.closedEmitted = true;
    this.emit({ type: "closed", reason });
  }

  private emit(e: VoiceEngineEvent) {
    this.emitter.emit(e);
  }
}

function mapCloseReason(reason: string, closingLocally: boolean): EngineCloseReason {
  if (closingLocally || reason === "close_requested") return "local";
  if (reason === "expired" || reason === "content" || reason === "remote_hangup") return reason;
  return "connection_lost";
}
