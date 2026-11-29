/**
 * Provider-neutral voice engine contract. The UI and session logic only depend on this file, so the
 * underlying provider (GPT-Live today) can be replaced without touching the conversation screen.
 */

export type Speaker = "user" | "coach";

export type TranscriptSegment = {
  /** Stable within one engine connection. */
  id: string;
  speaker: Speaker;
  text: string;
  /** Session timeline (ms) as reported by the provider. */
  startMs: number;
  endMs: number;
  /** True when the segment will receive no more updates. */
  final: boolean;
};

export type EngineCloseReason =
  | "local" // we asked to close
  | "expired" // provider session duration limit
  | "content" // provider safety filter ended the session
  | "remote_hangup"
  | "connection_lost"; // network / transport failure; may be recoverable by reconnecting

export type VoiceEngineEvent =
  | { type: "transcript"; segment: TranscriptSegment }
  | { type: "remote-audio"; stream: MediaStream }
  | { type: "coach-speaking"; speaking: boolean } // for engines without a remote audio stream
  | { type: "coach-level"; level: number } // measured output level when the engine plays audio itself
  | { type: "usage"; seconds: number }
  | { type: "closed"; reason: EngineCloseReason }
  | { type: "error"; code: string; message: string; fatal: boolean };

export type ConnectOptions = {
  mic: MediaStream;
  /** Continue an existing learning session (reconnect). */
  learningSessionId?: string;
  /** Text history to restore context after a reconnect. */
  history?: { speaker: Speaker; text: string }[];
  signal?: AbortSignal;
};

export type ConnectResult = {
  learningSessionId: string | null; // null when nothing is persisted (simulated demo)
  maxSessionSeconds: number;
  topicLabel: string | null;
  model: string | null;
};

export interface VoiceEngine {
  readonly provider: string;
  /** True for the demo engine. The UI must label simulated sessions clearly. */
  readonly simulated: boolean;
  connect(options: ConnectOptions): Promise<ConnectResult>;
  setMuted(muted: boolean): void;
  /** Gracefully end the provider session and release transport resources. Idempotent. */
  close(): Promise<void>;
  subscribe(listener: (event: VoiceEngineEvent) => void): () => void;
  /** Optional text input (demo mode when the browser has no speech recognition). */
  sendText?(text: string): void;
}

/** Error raised when our own API refuses to start a session (limits, config, auth). */
export class VoiceApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "VoiceApiError";
  }
}

/** Small typed emitter shared by engine implementations. */
export class EngineEmitter {
  private listeners = new Set<(e: VoiceEngineEvent) => void>();
  subscribe(listener: (e: VoiceEngineEvent) => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  emit(event: VoiceEngineEvent) {
    for (const l of this.listeners) {
      try {
        l(event);
      } catch (err) {
        console.error("[voice] listener failed", err);
      }
    }
  }
  clear() {
    this.listeners.clear();
  }
}
