"use client";

import { EngineEmitter, type ConnectOptions, type ConnectResult, type VoiceEngine, type VoiceEngineEvent } from "./engine";

/**
 * SIMULATED demo engine. No AI is involved: Alex's lines are scripted and spoken with the browser's
 * built-in speech synthesis; your speech is transcribed with the browser's speech recognition when
 * available (otherwise you type). Nothing is sent to OpenAI and nothing is saved to your progress.
 * Exists so the interface can be tried before an API key is configured.
 */

const SCRIPT = [
  "Hey! This is a simulated demo, so I'm not a real AI right now. But let's practice anyway. What did you get up to this weekend?",
  "Oh, nice. Tell me more about that. What was the best part?",
  "Interesting. If you could do it again, what would you do differently?",
  "Got it. Here's an expression you might like: \"to call it a day\". It means to stop working on something. When did you last call it a day early?",
  "Ha, fair enough. Let me push back a little: some people say weekends are overrated. What do you think?",
  "Good point. Once your API key is set up, the real Alex will actually respond to what you say. For now, that's the end of the demo script.",
];

type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};

export function browserSupportsSpeechRecognition() {
  if (typeof window === "undefined") return false;
  const w = window as unknown as Record<string, unknown>;
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export class SimulatedEngine implements VoiceEngine {
  readonly provider = "simulated";
  readonly simulated = true;

  private emitter = new EngineEmitter();
  private step = 0;
  private t0 = 0;
  private seq = 0;
  private muted = false;
  private closed = false;
  private recognition: SpeechRecognitionLike | null = null;
  private replyTimer: ReturnType<typeof setTimeout> | null = null;
  private coachSpeaking = false;

  subscribe(listener: (e: VoiceEngineEvent) => void) {
    return this.emitter.subscribe(listener);
  }

  async connect(_options: ConnectOptions): Promise<ConnectResult> {
    this.t0 = performance.now();
    this.startRecognition();
    setTimeout(() => this.coachTurn(), 600);
    return { learningSessionId: null, maxSessionSeconds: 5 * 60, topicLabel: "Demo · scripted", model: null };
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (muted) this.recognition?.stop();
    else this.startRecognition();
  }

  sendText(text: string) {
    const clean = text.trim();
    if (!clean || this.closed) return;
    this.userTurn(clean);
  }

  async close() {
    if (this.closed) return;
    this.closed = true;
    if (this.replyTimer) clearTimeout(this.replyTimer);
    this.recognition?.abort();
    if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
    this.emitter.emit({ type: "closed", reason: "local" });
  }

  private now() {
    return Math.round(performance.now() - this.t0);
  }

  private userTurn(text: string) {
    // Barge-in: user speech stops Alex mid-sentence, like the real engine.
    if (this.coachSpeaking && typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
    const t = this.now();
    this.emitter.emit({ type: "transcript", segment: { id: `u${++this.seq}`, speaker: "user", text, startMs: t, endMs: t, final: true } });
    if (this.replyTimer) clearTimeout(this.replyTimer);
    this.replyTimer = setTimeout(() => this.coachTurn(), 900);
  }

  private coachTurn() {
    if (this.closed || this.step >= SCRIPT.length) return;
    const text = SCRIPT[this.step++];
    const start = this.now();
    const id = `c${++this.seq}`;
    this.emitter.emit({ type: "transcript", segment: { id, speaker: "coach", text, startMs: start, endMs: start, final: true } });
    if (typeof speechSynthesis === "undefined") return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-US";
    const voice = speechSynthesis.getVoices().find((v) => v.lang === "en-US");
    if (voice) u.voice = voice;
    u.onstart = () => this.setCoachSpeaking(true);
    u.onend = u.onerror = () => this.setCoachSpeaking(false);
    speechSynthesis.speak(u);
  }

  private setCoachSpeaking(speaking: boolean) {
    this.coachSpeaking = speaking;
    this.emitter.emit({ type: "coach-speaking", speaking });
  }

  private startRecognition() {
    if (this.closed || this.muted || !browserSupportsSpeechRecognition()) return;
    const w = window as unknown as Record<string, new () => SpeechRecognitionLike>;
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!this.recognition) {
      const r = new Ctor();
      r.lang = "en-US";
      r.continuous = true;
      r.interimResults = false;
      r.onresult = (e) => {
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const res = e.results[i];
          if (res.isFinal && res[0].transcript.trim()) this.userTurn(res[0].transcript.trim());
        }
      };
      r.onerror = (e) => {
        if (e.error === "not-allowed") {
          this.emitter.emit({ type: "error", code: "speech_recognition_denied", message: "Speech recognition was blocked; type your replies instead.", fatal: false });
        }
      };
      // Browsers stop recognition after silence; keep it running while the demo is active.
      r.onend = () => {
        if (!this.closed && !this.muted) setTimeout(() => this.startRecognition(), 250);
      };
      this.recognition = r;
    }
    try {
      this.recognition.start();
    } catch {
      /* already started */
    }
  }
}
