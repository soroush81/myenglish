import {
  applySegment,
  emptyModel,
  finalizeOpenTurns,
  historyForReconnect,
  MAX_RECONNECT_ATTEMPTS,
  reconnectDelayMs,
  transcriptStats,
  unsavedTurns,
  type ConversationModel,
} from "./conversation-model";
import { VoiceApiError, type VoiceEngine, type VoiceEngineEvent } from "./engine";

export type Phase = "idle" | "requesting-mic" | "connecting" | "live" | "reconnecting" | "ending" | "ended" | "error";

export type EndReason = "user_ended" | "time_limit" | "expired" | "content" | "connection_lost" | "error" | "page_closed";

export type ConversationSummary = {
  simulated: boolean;
  persisted: boolean;
  activeSeconds: number;
  recordedSeconds: number | null;
  learningSessionId: string | null;
  reason: EndReason;
  stats: ReturnType<typeof transcriptStats>;
};

export type ConversationSnapshot = {
  phase: Phase;
  simulated: boolean;
  model: ConversationModel;
  muted: boolean;
  micLevel: number;
  coachLevel: number;
  coachSpeaking: boolean;
  elapsedSeconds: number;
  maxSessionSeconds: number | null;
  topicLabel: string | null;
  error: { code: string; message: string } | null;
  notice: string | null;
  online: boolean;
  reconnectAttempt: number;
  summary: ConversationSummary | null;
  canType: boolean;
};

export type ControllerDeps = {
  createEngine: () => VoiceEngine;
  getMicrophone: () => Promise<MediaStream>;
  fetch: typeof fetch;
  /** Attach the remote audio stream to an audio output; returns a detach function. */
  playRemoteAudio: (stream: MediaStream) => () => void;
  /** Start measuring a stream's level; returns a stop function. */
  meter: (stream: MediaStream, onLevel: (level: number) => void) => () => void;
  sendBeacon?: (url: string, body: string) => boolean;
  isOnline?: () => boolean;
  now?: () => number;
  setTimer?: typeof setTimeout;
  clearTimer?: typeof clearTimeout;
  setTicker?: typeof setInterval;
  clearTicker?: typeof clearInterval;
};

const TRANSIENT = new Set([
  "webrtc_failed",
  "openai_unreachable",
  "openai_unavailable",
  "openai_rate_limited",
  "limits_unavailable",
  "gemini_connect_failed",
  "gemini_setup_timeout",
  "gemini_unavailable",
]);

/**
 * Owns one voice conversation: mic → engine connection → transcript → persistence → end.
 * Framework-agnostic; React subscribes via useSyncExternalStore.
 */
export class ConversationController {
  private state: ConversationSnapshot;
  private listeners = new Set<() => void>();
  private engine: VoiceEngine | null = null;
  private unsubscribeEngine: (() => void) | null = null;
  private mic: MediaStream | null = null;
  private stopMicMeter: (() => void) | null = null;
  private stopCoachMeter: (() => void) | null = null;
  private detachAudio: (() => void) | null = null;
  private learningSessionId: string | null = null;
  private epoch = -1;
  private startedAt = 0;
  private savedKeys = new Set<string>();
  private flushing: Promise<void> | null = null;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private ticker: ReturnType<typeof setInterval> | null = null;
  private usageByEpoch = new Map<number, number>();
  private ending = false;
  private disposed = false;
  private warnedTimeLimit = false;
  private readonly d: Required<Omit<ControllerDeps, "sendBeacon">> & Pick<ControllerDeps, "sendBeacon">;

  constructor(
    deps: ControllerDeps,
    private readonly simulated: boolean,
  ) {
    this.d = {
      isOnline: () => (typeof navigator === "undefined" ? true : navigator.onLine),
      now: () => Date.now(),
      // Wrapped: browsers throw "Illegal invocation" if timers are called as methods of another object.
      setTimer: ((fn: () => void, ms?: number) => setTimeout(fn, ms)) as typeof setTimeout,
      clearTimer: ((id?: ReturnType<typeof setTimeout>) => clearTimeout(id)) as typeof clearTimeout,
      setTicker: ((fn: () => void, ms?: number) => setInterval(fn, ms)) as typeof setInterval,
      clearTicker: ((id?: ReturnType<typeof setInterval>) => clearInterval(id)) as typeof clearInterval,
      ...deps,
    };
    this.state = {
      phase: "idle",
      simulated,
      model: emptyModel,
      muted: false,
      micLevel: 0,
      coachLevel: 0,
      coachSpeaking: false,
      elapsedSeconds: 0,
      maxSessionSeconds: null,
      topicLabel: null,
      error: null,
      notice: null,
      // Assume online for the first (server + hydration) render; the hook syncs the real value on mount.
      online: true,
      reconnectAttempt: 0,
      summary: null,
      canType: false,
    };
  }

  // ── store API ──
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  getSnapshot = () => this.state;
  private set(patch: Partial<ConversationSnapshot>) {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }

  // ── commands ──
  async start() {
    if (!["idle", "error", "ended"].includes(this.state.phase)) return;
    this.reset();
    this.set({ phase: "requesting-mic" });
    try {
      this.mic = await this.d.getMicrophone();
    } catch (err) {
      this.set({ phase: "error", error: describeMicError(err) });
      return;
    }
    this.stopMicMeter = this.d.meter(this.mic, (level) => this.set({ micLevel: this.state.muted ? 0 : level }));
    this.startedAt = this.d.now();
    await this.connect(false);
  }

  setMuted(muted: boolean) {
    this.engine?.setMuted(muted);
    this.set({ muted, micLevel: muted ? 0 : this.state.micLevel });
  }

  sendText(text: string) {
    this.engine?.sendText?.(text);
  }

  async end(reason: EndReason = "user_ended") {
    if (this.ending || !["connecting", "live", "reconnecting", "error"].includes(this.state.phase)) return;
    this.ending = true;
    this.set({ phase: "ending" });
    this.stopTicker();
    await this.engine?.close().catch(() => {});
    this.releaseMedia();
    this.set({ model: finalizeOpenTurns(this.state.model) });
    await this.flush();

    let recordedSeconds: number | null = null;
    let persisted = false;
    if (!this.simulated && this.learningSessionId) {
      try {
        const res = await this.d.fetch(`/api/sessions/${this.learningSessionId}/end`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(this.endPayload(reason)),
        });
        if (res.ok) {
          const body = await res.json();
          recordedSeconds = body.recordedSeconds ?? null;
          persisted = true;
        }
      } catch {
        /* reported below via persisted=false */
      }
    }
    this.set({
      phase: "ended",
      summary: {
        simulated: this.simulated,
        persisted,
        activeSeconds: this.state.elapsedSeconds,
        recordedSeconds,
        learningSessionId: this.learningSessionId,
        reason,
        stats: transcriptStats(this.state.model),
      },
      notice: endNotice(reason, this.simulated, persisted, Boolean(this.learningSessionId)),
    });
  }

  /** Best-effort persistence when the tab is closing (no awaiting possible). */
  onPageHide() {
    if (this.simulated || !this.learningSessionId || this.ending || !this.d.sendBeacon) return;
    const turns = unsavedTurns(this.state.model, this.savedKeys);
    if (turns.length) this.d.sendBeacon(`/api/sessions/${this.learningSessionId}/turns`, JSON.stringify({ turns: turns.map(toTurnPayload) }));
    this.d.sendBeacon(`/api/sessions/${this.learningSessionId}/end`, JSON.stringify(this.endPayload("page_closed")));
  }

  setOnline(online: boolean) {
    this.set({ online });
  }

  /** Called when the owning component mounts (supports React StrictMode's mount → unmount → mount). */
  revive() {
    this.disposed = false;
  }

  /** Stop everything owned by this conversation (component unmount). Store subscriptions are left to React. */
  dispose() {
    this.disposed = true;
    this.stopTicker();
    if (this.flushTimer) this.d.clearTimer(this.flushTimer);
    if (["connecting", "live", "reconnecting"].includes(this.state.phase)) this.onPageHide();
    void this.engine?.close().catch(() => {});
    this.unsubscribeEngine?.();
    this.releaseMedia();
  }

  // ── internals ──
  private reset() {
    this.learningSessionId = null;
    this.epoch = -1;
    this.savedKeys = new Set();
    this.usageByEpoch.clear();
    this.ending = false;
    this.warnedTimeLimit = false;
    this.set({
      model: emptyModel,
      error: null,
      notice: null,
      summary: null,
      elapsedSeconds: 0,
      maxSessionSeconds: null,
      reconnectAttempt: 0,
      muted: false,
      coachSpeaking: false,
      coachLevel: 0,
    });
  }

  private async connect(isReconnect: boolean): Promise<void> {
    if (!this.mic || this.disposed) return;
    const epoch = ++this.epoch;
    const offsetMs = this.d.now() - this.startedAt;
    this.unsubscribeEngine?.();
    const engine = this.d.createEngine();
    this.engine = engine;
    this.unsubscribeEngine = engine.subscribe((e) => this.onEngineEvent(epoch, offsetMs, e));
    if (!isReconnect) this.set({ phase: "connecting" });
    try {
      const result = await engine.connect({
        mic: this.mic,
        learningSessionId: this.learningSessionId ?? undefined,
        history: isReconnect ? historyForReconnect(this.state.model) : undefined,
      });
      if (this.disposed || this.ending) {
        await engine.close();
        return;
      }
      this.learningSessionId = result.learningSessionId ?? this.learningSessionId;
      if (this.state.muted) engine.setMuted(true);
      this.set({
        phase: "live",
        // The server returns the remaining allowance; convert it to a limit on our conversation timer.
        maxSessionSeconds: this.state.elapsedSeconds + result.maxSessionSeconds,
        topicLabel: result.topicLabel ?? this.state.topicLabel,
        reconnectAttempt: 0,
        notice: isReconnect ? "Reconnected. Alex remembers the conversation so far." : null,
        canType: Boolean(engine.sendText),
      });
      this.startTicker();
    } catch (err) {
      const e = err instanceof VoiceApiError ? err : new VoiceApiError("unknown", "Couldn't start the conversation.", 0);
      if (isReconnect && TRANSIENT.has(e.code)) return this.reconnect();
      if (this.learningSessionId) {
        // A real conversation happened: save it, then show the error.
        await this.end("error");
        this.set({ error: { code: e.code, message: e.message } });
        return;
      }
      this.releaseMedia();
      this.set({ phase: "error", error: { code: e.code, message: e.message } });
    }
  }

  private async reconnect() {
    if (this.ending || this.disposed) return;
    this.stopTicker();
    const attempt = this.state.reconnectAttempt;
    if (attempt >= MAX_RECONNECT_ATTEMPTS) {
      await this.end("connection_lost");
      return;
    }
    this.set({
      phase: "reconnecting",
      reconnectAttempt: attempt + 1,
      coachSpeaking: false,
      coachLevel: 0,
      model: finalizeOpenTurns(this.state.model),
    });
    void this.flush();
    this.stopCoachMeter?.();
    this.detachAudio?.();
    await new Promise((r) => this.d.setTimer(r, reconnectDelayMs(attempt)));
    // Wait (bounded) for the network to come back before spending an attempt.
    for (let i = 0; i < 30 && !this.d.isOnline() && !this.ending; i++) {
      await new Promise((r) => this.d.setTimer(r, 1000));
    }
    if (this.ending || this.disposed) return;
    await this.connect(true);
  }

  private onEngineEvent(epoch: number, offsetMs: number, e: VoiceEngineEvent) {
    if (epoch !== this.epoch || this.disposed) return;
    switch (e.type) {
      case "transcript":
        this.set({ model: applySegment(this.state.model, epoch, offsetMs, e.segment) });
        if (e.segment.final) this.scheduleFlush();
        break;
      case "remote-audio":
        this.detachAudio?.();
        this.stopCoachMeter?.();
        this.detachAudio = this.d.playRemoteAudio(e.stream);
        this.stopCoachMeter = this.d.meter(e.stream, (level) => this.set({ coachLevel: level }));
        break;
      case "coach-speaking":
        this.set({ coachSpeaking: e.speaking });
        break;
      case "coach-level":
        this.set({ coachLevel: e.level });
        break;
      case "usage":
        this.usageByEpoch.set(epoch, e.seconds);
        break;
      case "closed":
        if (this.ending || e.reason === "local") return;
        if (e.reason === "connection_lost") void this.reconnect();
        else void this.end(e.reason === "expired" ? "expired" : e.reason === "content" ? "content" : "connection_lost");
        break;
      case "error":
        if (e.fatal) void this.reconnect();
        else if (e.code === "speech_recognition_denied") this.set({ notice: e.message, canType: true });
        else console.warn("[voice] provider error", e.code, e.message);
        break;
    }
  }

  private startTicker() {
    this.stopTicker();
    this.ticker = this.d.setTicker(() => {
      if (this.state.phase !== "live") return;
      const elapsed = this.state.elapsedSeconds + 1;
      this.set({ elapsedSeconds: elapsed });
      const max = this.state.maxSessionSeconds;
      if (max && !this.warnedTimeLimit && max - elapsed <= 60 && max > 120) {
        this.warnedTimeLimit = true;
        this.set({ notice: "One minute left in this conversation." });
      }
      if (max && elapsed >= max) void this.end("time_limit");
    }, 1000);
  }

  private stopTicker() {
    if (this.ticker) this.d.clearTicker(this.ticker);
    this.ticker = null;
  }

  private scheduleFlush() {
    if (this.simulated || this.flushTimer) return;
    this.flushTimer = this.d.setTimer(() => {
      this.flushTimer = null;
      void this.flush();
    }, 2500);
  }

  private async flush(): Promise<void> {
    if (this.simulated || !this.learningSessionId) return;
    if (this.flushTimer) {
      this.d.clearTimer(this.flushTimer);
      this.flushTimer = null;
    }
    if (this.flushing) await this.flushing;
    const turns = unsavedTurns(this.state.model, this.savedKeys);
    if (!turns.length) return;
    const id = this.learningSessionId;
    this.flushing = (async () => {
      try {
        const res = await this.d.fetch(`/api/sessions/${id}/turns`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ turns: turns.map(toTurnPayload) }),
        });
        if (res.ok) turns.forEach((t) => this.savedKeys.add(t.key));
        else if (res.status === 401) this.set({ notice: "Your login expired. The transcript can't be saved until you sign in again." });
      } catch {
        /* retried on the next flush */
      } finally {
        this.flushing = null;
      }
    })();
    await this.flushing;
  }

  private endPayload(reason: EndReason) {
    const usage = [...this.usageByEpoch.values()].reduce((s, v) => s + v, 0);
    return { activeSeconds: this.state.elapsedSeconds, usageSeconds: usage > 0 ? usage : undefined, reason };
  }

  private releaseMedia() {
    this.stopMicMeter?.();
    this.stopCoachMeter?.();
    this.detachAudio?.();
    this.stopMicMeter = this.stopCoachMeter = this.detachAudio = null;
    this.mic?.getTracks().forEach((t) => t.stop());
    this.mic = null;
    this.set({ micLevel: 0, coachLevel: 0, coachSpeaking: false });
  }
}

function toTurnPayload(t: { index: number; speaker: "user" | "coach"; text: string; startMs: number; endMs: number }) {
  return { index: t.index, speaker: t.speaker, text: t.text, startMs: Math.round(t.startMs), endMs: Math.round(t.endMs) };
}

export function describeMicError(err: unknown): { code: string; message: string } {
  const name = (err as { name?: string })?.name;
  if (name === "NotAllowedError" || name === "SecurityError")
    return { code: "mic_denied", message: "Microphone access was blocked. Allow the microphone for this site in your browser settings, then try again." };
  if (name === "NotFoundError" || name === "OverconstrainedError")
    return { code: "mic_missing", message: "No microphone was found. Connect one and try again." };
  if (name === "NotReadableError")
    return { code: "mic_busy", message: "Your microphone is being used by another app. Close it and try again." };
  if (name === "TypeError")
    return { code: "mic_insecure", message: "The microphone needs a secure (HTTPS) connection." };
  return { code: "mic_error", message: "Couldn't access the microphone." };
}

function endNotice(reason: EndReason, simulated: boolean, persisted: boolean, hadSession: boolean): string | null {
  if (simulated) return "That was a simulated demo. Nothing was saved to your progress.";
  if (hadSession && !persisted) return "The conversation ended, but saving failed. Check your connection.";
  switch (reason) {
    case "time_limit":
      return "Time's up for this conversation. Nice work.";
    case "expired":
      return "The voice session reached its maximum length.";
    case "content":
      return "The session was ended by the provider's safety system.";
    case "connection_lost":
      return "The connection was lost and couldn't be restored. Everything up to that point was saved.";
    default:
      return null;
  }
}
