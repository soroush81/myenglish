"use client";

import { ChevronRight, Loader2, Mic, Play, RotateCcw, Square, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { usePracticeTimer } from "@/components/practice/use-practice-timer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FEATURES, sentencesFor, type FeatureId } from "@/lib/shadowing/sentences";
import { normalizeWords } from "@/lib/shadowing/compare";
import { readJson } from "@/lib/http";
import { cn, formatDuration } from "@/lib/utils";

type Result = {
  transcript: string;
  matchRatio: number;
  words: { word: string; status: "ok" | "missed" | "changed"; heard?: string }[];
  feedback: string[];
};

const MAX_RECORD_MS = 15_000;

/** Hear → repeat → record → compare → feedback → repeat. */
export function ShadowingPractice() {
  const timer = usePracticeTimer("shadowing");
  const [feature, setFeature] = useState<FeatureId>("flap_t");
  const [index, setIndex] = useState(0);
  const list = sentencesFor(feature);
  const sentence = list[index % list.length];
  const info = FEATURES.find((f) => f.id === feature)!;

  const [recording, setRecording] = useState(false);
  const [clipUrl, setClipUrl] = useState<string | null>(null);
  const [clip, setClip] = useState<Blob | null>(null);
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const stopTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (clipUrl) URL.revokeObjectURL(clipUrl);
  }, [clipUrl]);

  function reset() {
    setClip(null);
    setClipUrl(null);
    setResult(null);
    setError(null);
  }

  // Natural reference voice from Gemini TTS, cached per sentence; falls back to the browser's voice.
  const aiAudio = useRef(new Map<string, string>());
  const player = useRef<HTMLAudioElement | null>(null);
  const [voiceSource, setVoiceSource] = useState<"ai" | "browser" | null>(null);
  const [aiUnavailable, setAiUnavailable] = useState<string | null>(null);
  const [loadingVoice, setLoadingVoice] = useState(false);

  async function speak(rate: number) {
    timer.interact();
    if (!aiUnavailable) {
      let url = aiAudio.current.get(sentence.id);
      if (!url) {
        setLoadingVoice(true);
        try {
          const res = await fetch("/api/tts/shadowing", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ sentenceId: sentence.id }),
          });
          if (res.ok) {
            url = URL.createObjectURL(await res.blob());
            aiAudio.current.set(sentence.id, url);
          } else {
            const body = await res.json().catch(() => null);
            setAiUnavailable(body?.error?.message ?? "AI voice unavailable; using your browser's voice.");
          }
        } catch {
          setAiUnavailable("AI voice unavailable; using your browser's voice.");
        } finally {
          setLoadingVoice(false);
        }
      }
      if (url) {
        const a = (player.current ??= new Audio());
        a.src = url;
        a.playbackRate = rate;
        a.preservesPitch = true;
        void a.play().catch(() => {});
        setVoiceSource("ai");
        return;
      }
    }
    browserSpeak(rate);
  }

  function browserSpeak(rate: number) {
    setVoiceSource("browser");
    if (typeof speechSynthesis === "undefined") {
      setError("This browser has no built-in voice for the reference audio.");
      return;
    }
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(sentence.text);
    u.lang = "en-US";
    u.rate = rate;
    const voice = speechSynthesis.getVoices().find((v) => v.lang === "en-US");
    if (voice) u.voice = voice;
    speechSynthesis.speak(u);
  }

  async function startRecording() {
    timer.interact();
    reset();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const mime = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find((m) => MediaRecorder.isTypeSupported?.(m)) ?? "";
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
        setClip(blob);
        setClipUrl(URL.createObjectURL(blob));
        setRecording(false);
      };
      rec.start();
      recorder.current = rec;
      setRecording(true);
      stopTimer.current = setTimeout(() => rec.state === "recording" && rec.stop(), MAX_RECORD_MS);
    } catch {
      setError("Microphone access was blocked. Allow it for this site and try again.");
    }
  }

  function stopRecording() {
    timer.interact();
    if (stopTimer.current) clearTimeout(stopTimer.current);
    if (recorder.current?.state === "recording") recorder.current.stop();
  }

  async function check() {
    if (!clip) return;
    timer.interact();
    setChecking(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("audio", clip, "attempt");
      fd.append("sentenceId", sentence.id);
      const res = await fetch("/api/shadowing/attempt", { method: "POST", body: fd });
      const { ok, body: parsed, message } = await readJson(res);
      const body = parsed as any; // eslint-disable-line @typescript-eslint/no-explicit-any
      if (!ok) throw new Error(message ?? "Couldn't check the recording.");
      setResult(body);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setChecking(false);
    }
  }

  const focus = new Set(sentence.focus.flatMap((f) => normalizeWords(f)));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Pronunciation focus">
        {FEATURES.map((f) => (
          <button
            key={f.id}
            role="tab"
            aria-selected={f.id === feature}
            onClick={() => {
              setFeature(f.id);
              setIndex(0);
              reset();
            }}
            className={cn("rounded-full border px-3 py-1 text-sm transition-colors", f.id === feature ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent")}
          >
            {f.label}
          </button>
        ))}
      </div>

      <Card className="gap-5 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Badge variant="secondary">{info.label}</Badge>
          <span className="text-xs tabular-nums text-muted-foreground">
            Sentence {(index % list.length) + 1}/{list.length} · active {formatDuration(timer.seconds)}
          </span>
        </div>
        <p className="text-sm text-muted-foreground">{info.tip}</p>

        <p className="text-xl leading-relaxed font-medium sm:text-2xl">
          {sentence.text.split(/\s+/).map((w, i) => {
            const n = normalizeWords(w);
            const isFocus = n.some((x) => focus.has(x));
            return (
              <span key={i} className={cn(isFocus && "rounded bg-primary/10 px-0.5 text-primary")}>
                {w}{" "}
              </span>
            );
          })}
        </p>

        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => speak(1)}>
            <Volume2 /> Listen
          </Button>
          <Button variant="outline" onClick={() => speak(0.75)}>
            <Volume2 /> Slow
          </Button>
          {recording ? (
            <Button variant="destructive" onClick={stopRecording}>
              <Square /> Stop
            </Button>
          ) : (
            <Button onClick={startRecording}>
              <Mic /> {clip ? "Record again" : "Record yourself"}
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          {loadingVoice
            ? "Generating the AI voice…"
            : voiceSource === "browser"
              ? "Reference voice: your browser's synthetic voice."
              : "Reference voice: AI-generated natural American voice (Gemini), not a recording of a real speaker."}{" "}
          Listen, then repeat right away, copying the rhythm.
          {aiUnavailable ? <span className="block text-warning">{aiUnavailable}</span> : null}
        </p>

        {recording ? (
          <p role="status" className="flex items-center gap-2 text-sm text-destructive">
            <span className="size-2 animate-pulse rounded-full bg-destructive" /> Recording… (max 15 seconds)
          </p>
        ) : null}

        {clipUrl && !recording ? (
          <div className="flex flex-wrap items-center gap-3">
            <audio src={clipUrl} controls className="h-10 max-w-full" aria-label="Your recording" />
            <Button onClick={check} disabled={checking}>
              {checking ? <Loader2 className="animate-spin" /> : <Play />} Check
            </Button>
          </div>
        ) : null}

        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}

        {result ? (
          <div className="flex flex-col gap-3 rounded-lg bg-muted p-4">
            <div className="flex items-baseline justify-between">
              <span className="text-sm font-medium">Words understood</span>
              <span className="text-2xl font-semibold tabular-nums">{Math.round(result.matchRatio * 100)}%</span>
            </div>
            <p className="flex flex-wrap gap-1.5" aria-label="Word by word">
              {result.words.map((w, i) => (
                <span
                  key={i}
                  title={w.status === "changed" ? `heard "${w.heard}"` : w.status}
                  className={cn(
                    "rounded px-1.5 py-0.5 text-sm",
                    w.status === "ok" && "bg-success/15 text-success",
                    w.status === "changed" && "bg-warning/20 text-warning",
                    w.status === "missed" && "bg-destructive/15 text-destructive line-through",
                  )}
                >
                  {w.word}
                  {w.status === "changed" ? ` → ${w.heard}` : ""}
                </span>
              ))}
            </p>
            <p className="text-xs text-muted-foreground">Heard: &ldquo;{result.transcript || "(no speech detected)"}&rdquo;</p>
            <ul className="list-disc pl-5 text-sm">
              {result.feedback.map((l) => <li key={l}>{l}</li>)}
            </ul>
            <p className="text-xs text-muted-foreground">
              Measured by speech recognition: it shows whether each word was understood, not an exact phoneme analysis.
            </p>
          </div>
        ) : null}

        <div className="flex flex-wrap justify-end gap-2">
          {result ? (
            <Button variant="outline" onClick={startRecording}>
              <RotateCcw /> Try again
            </Button>
          ) : null}
          <Button
            variant="ghost"
            onClick={() => {
              timer.interact();
              setIndex((i) => i + 1);
              reset();
            }}
          >
            Next sentence <ChevronRight />
          </Button>
        </div>
      </Card>
    </div>
  );
}
