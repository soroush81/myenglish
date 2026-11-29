"use client";

import { Eye, EyeOff, Loader2, Pause, Play, Plus, RotateCcw, SkipForward, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { usePracticeTimer } from "@/components/practice/use-practice-timer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { LEVELS, type ListeningExercise, type MissType } from "@/lib/listening/exercise";
import { readJson } from "@/lib/http";
import { cn, formatDuration } from "@/lib/utils";

type Loaded = { id: string; level: number; exercise: ListeningExercise };
type Result = { score: number; correct: number; total: number; mainDifficulty: MissType | null };

const SPEEDS = [0.75, 0.9, 1] as const;
const MISS_OPTIONS: { value: MissType; label: string }[] = [
  { value: "vocabulary", label: "Didn't know a word" },
  { value: "connected_speech", label: "Words ran together" },
  { value: "speed", label: "Too fast" },
  { value: "other", label: "Something else" },
];

function pickVoices(): SpeechSynthesisVoice[] {
  if (typeof speechSynthesis === "undefined") return [];
  const all = speechSynthesis.getVoices();
  const us = all.filter((v) => v.lang === "en-US");
  return us.length ? us : all.filter((v) => v.lang.startsWith("en"));
}

export function ListeningLab() {
  const timer = usePracticeTimer("listening");
  const [level, setLevel] = useState(2);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<Loaded | null>(null);

  async function generate() {
    timer.interact();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/listening/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ level }),
      });
      const { ok, body: parsed, message } = await readJson(res);
      const body = parsed as any; // eslint-disable-line @typescript-eslint/no-explicit-any
      if (!ok) throw new Error(message ?? "Couldn't create an exercise.");
      setData(body);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  if (data) return <Exercise key={data.id} data={data} onInteract={timer.interact} onNew={() => setData(null)} seconds={timer.seconds} />;

  return (
    <Card className="gap-5 p-6">
      <div className="flex flex-col gap-1">
        <p className="font-medium">Choose a level</p>
        <p className="text-sm text-muted-foreground">
          Each exercise is a new, original dialogue written by AI and read by natural AI voices (Gemini) when available,
          otherwise by your browser&apos;s voices. It&apos;s practice audio, not a recording of real speakers.
        </p>
      </div>
      <div className="grid gap-2 sm:grid-cols-5" role="radiogroup" aria-label="Level">
        {LEVELS.map((l) => (
          <button
            key={l.level}
            role="radio"
            aria-checked={level === l.level}
            onClick={() => setLevel(l.level)}
            className={cn("flex flex-col gap-0.5 rounded-lg border p-3 text-left text-sm transition-colors", level === l.level ? "border-primary bg-primary/5" : "hover:bg-accent/60")}
          >
            <span className="font-semibold">Level {l.level}</span>
            <span className="text-xs text-muted-foreground">{l.label}</span>
          </button>
        ))}
      </div>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <Button size="lg" onClick={generate} disabled={loading} className="self-start">
        {loading ? <Loader2 className="animate-spin" /> : <Sparkles />} {loading ? "Writing your exercise…" : "Start exercise"}
      </Button>
    </Card>
  );
}

function Exercise({ data, onInteract, onNew, seconds }: { data: Loaded; onInteract: () => void; onNew: () => void; seconds: number }) {
  const ex = data.exercise;
  const baseRate = LEVELS[data.level - 1].rate;
  const [speed, setSpeed] = useState<number>(1);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState<number | null>(null);
  const [showTranscript, setShowTranscript] = useState(false);
  const [usedTranscript, setUsedTranscript] = useState(false);
  const [replays, setReplays] = useState(0);
  const [answers, setAnswers] = useState<(number | null)[]>(() => ex.questions.map(() => null));
  const [reasons, setReasons] = useState<(MissType | null)[]>(() => ex.questions.map(() => null));
  const [submitted, setSubmitted] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedWords, setSavedWords] = useState<Set<string>>(new Set());
  const stopRef = useRef(false);
  // Full-dialogue audio from Gemini TTS (two speakers); line replays use the browser voice.
  const aiCapable = ex.speakers.length === 2;
  const [aiUrl, setAiUrl] = useState<string | null>(null);
  const [aiNote, setAiNote] = useState<string | null>(aiCapable ? null : "3-speaker dialogues use your browser's voices.");
  const [aiLoading, setAiLoading] = useState(false);
  const player = useRef<HTMLAudioElement | null>(null);

  useEffect(() => () => {
    if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
    player.current?.pause();
  }, []);
  useEffect(() => {
    if (player.current) player.current.playbackRate = speed;
  }, [speed]);

  /** Play the whole dialogue: natural AI voices when available, otherwise the browser's voices. */
  async function playAll() {
    onInteract();
    let url = aiUrl;
    if (aiCapable && !aiNote && !url) {
      setAiLoading(true);
      try {
        const res = await fetch(`/api/tts/listening/${data.id}`, { method: "POST" });
        if (res.ok) {
          url = URL.createObjectURL(await res.blob());
          setAiUrl(url);
        } else {
          const body = await res.json().catch(() => null);
          setAiNote(body?.error?.message ?? "AI voices unavailable; using your browser's voices.");
        }
      } catch {
        setAiNote("AI voices unavailable; using your browser's voices.");
      } finally {
        setAiLoading(false);
      }
    }
    if (url) {
      if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
      const a = (player.current ??= new Audio());
      if (a.src !== url) a.src = url;
      a.currentTime = 0;
      a.playbackRate = speed;
      a.preservesPitch = true;
      a.onended = () => setPlaying(false);
      setReplays((r) => r + 1);
      setPlaying(true);
      void a.play().catch(() => setPlaying(false));
      return;
    }
    void playFrom(0);
  }

  const voiceFor = (speaker: string) => {
    const voices = pickVoices();
    const i = ex.speakers.findIndex((s) => s.name === speaker);
    return { voice: voices.length ? voices[i % voices.length] : undefined, pitch: voices.length > i ? 1 : [1, 0.8, 1.2][i] ?? 1 };
  };

  function speakLine(i: number): Promise<void> {
    return new Promise((resolve) => {
      if (typeof speechSynthesis === "undefined") return resolve();
      const line = ex.lines[i];
      const u = new SpeechSynthesisUtterance(line.text);
      const { voice, pitch } = voiceFor(line.speaker);
      u.lang = "en-US";
      if (voice) u.voice = voice;
      u.pitch = pitch;
      u.rate = baseRate * speed;
      u.onend = () => resolve();
      u.onerror = () => resolve();
      setCurrent(i);
      speechSynthesis.speak(u);
    });
  }

  async function playFrom(start: number, single = false) {
    onInteract();
    if (typeof speechSynthesis === "undefined") {
      setError("This browser has no built-in voices for playback. Try Chrome or Safari.");
      return;
    }
    player.current?.pause();
    speechSynthesis.cancel();
    stopRef.current = false;
    setPlaying(true);
    if (start === 0 || single) setReplays((r) => r + 1);
    for (let i = start; i < ex.lines.length; i++) {
      if (stopRef.current) break;
      await speakLine(i);
      if (single) break;
    }
    setPlaying(false);
  }

  function stop() {
    player.current?.pause();
    stopRef.current = true;
    if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
    setPlaying(false);
  }

  async function submit() {
    onInteract();
    setSubmitted(true);
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/listening/${data.id}/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers, reasons, playbackRate: speed, replays, usedTranscript }),
      });
      const { ok, body: parsed, message } = await readJson(res);
      const body = parsed as any; // eslint-disable-line @typescript-eslint/no-explicit-any
      if (!ok) throw new Error(message ?? "Couldn't save your answers.");
      setResult(body);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function saveWord(v: { expression: string; meaning: string }) {
    onInteract();
    const res = await fetch("/api/vocabulary", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ expression: v.expression, meaning: v.meaning, kind: "expression", register: "neutral", difficulty: "B2", source: "manual", context: `Listening: ${ex.title}` }),
    });
    if (res.ok || res.status === 409) setSavedWords((s) => new Set(s).add(v.expression));
  }

  const allAnswered = answers.every((a) => a !== null);
  const wrong = (i: number) => submitted && answers[i] !== ex.questions[i].answer_index;

  return (
    <div className="flex flex-col gap-4">
      <Card className="gap-4 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-col gap-1">
            <p className="text-lg font-semibold">{ex.title}</p>
            <p className="text-sm text-muted-foreground">{ex.scenario}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Badge>Level {data.level}</Badge>
            <Badge variant="warning">{aiUrl ? "AI-written · AI voices (Gemini)" : "AI-written · synthetic voices"}</Badge>
          </div>
        </div>
        <p className="text-sm text-muted-foreground">Speakers: {ex.speakers.map((s) => `${s.name} (${s.description})`).join(" · ")}</p>

        <div className="flex flex-wrap items-center gap-2">
          {playing ? (
            <Button onClick={stop} variant="secondary"><Pause /> Stop</Button>
          ) : (
            <Button onClick={playAll} disabled={aiLoading}>
              {aiLoading ? <Loader2 className="animate-spin" /> : <Play />} {aiLoading ? "Preparing voices…" : replays ? "Play again" : "Play"}
            </Button>
          )}
          <div className="flex rounded-lg border p-0.5" role="group" aria-label="Playback speed">
            {SPEEDS.map((s) => (
              <button key={s} onClick={() => setSpeed(s)} aria-pressed={speed === s} className={cn("rounded-md px-2.5 py-1 text-sm", speed === s && "bg-primary text-primary-foreground")}>
                {s}×
              </button>
            ))}
          </div>
          <Button
            variant="outline"
            onClick={() => {
              onInteract();
              setShowTranscript((v) => !v);
              setUsedTranscript(true);
            }}
            aria-pressed={showTranscript}
          >
            {showTranscript ? <EyeOff /> : <Eye />} {showTranscript ? "Hide transcript" : "Show transcript"}
          </Button>
          <span className="text-xs tabular-nums text-muted-foreground">
            plays {replays} · active {formatDuration(seconds)}
          </span>
        </div>
        <p className="text-xs text-muted-foreground">
          Tip: listen once without the transcript first. Tap any line to replay just that sentence (browser voice).
          {aiNote ? <span className="block text-warning">{aiNote}</span> : null}
        </p>

        <ol className="flex flex-col gap-1" aria-label="Dialogue lines">
          {ex.lines.map((l, i) => (
            <li key={i}>
              <button
                onClick={() => playFrom(i, true)}
                className={cn("flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition-colors hover:bg-accent/60", current === i && playing && "bg-primary/10")}
                aria-label={`Replay line ${i + 1}`}
              >
                <SkipForward className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                <span className="w-16 shrink-0 font-medium text-muted-foreground">{l.speaker}</span>
                <span className={cn(!showTranscript && "select-none blur-sm")} aria-hidden={!showTranscript}>
                  {showTranscript ? l.text : l.text.replace(/\S/g, "•")}
                </span>
              </button>
            </li>
          ))}
        </ol>
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      </Card>

      <Card className="gap-5 p-6">
        <p className="font-semibold">Questions</p>
        <ol className="flex flex-col gap-5">
          {ex.questions.map((q, i) => (
            <li key={i} className="flex flex-col gap-2">
              <p className="text-sm font-medium">
                {i + 1}. {q.question} <Badge variant="outline" className="ml-1">{q.type}</Badge>
              </p>
              <div className="grid gap-1.5 sm:grid-cols-2" role="radiogroup" aria-label={`Question ${i + 1}`}>
                {q.options.map((o, k) => (
                  <button
                    key={k}
                    role="radio"
                    aria-checked={answers[i] === k}
                    disabled={submitted}
                    onClick={() => {
                      onInteract();
                      setAnswers((a) => a.map((x, j) => (j === i ? k : x)));
                    }}
                    className={cn(
                      "rounded-lg border px-3 py-2 text-left text-sm transition-colors",
                      answers[i] === k && !submitted && "border-primary bg-primary/5",
                      submitted && k === q.answer_index && "border-success bg-success/10",
                      submitted && answers[i] === k && k !== q.answer_index && "border-destructive bg-destructive/10",
                    )}
                  >
                    {o}
                  </button>
                ))}
              </div>
              {wrong(i) ? (
                <div className="flex flex-col gap-2 rounded-lg bg-muted p-3 text-sm">
                  <p>
                    The answer was in: <span className="font-medium">&ldquo;{ex.lines[q.line_index]?.text}&rdquo;</span>{" "}
                    <button className="text-primary underline-offset-4 hover:underline" onClick={() => playFrom(q.line_index, true)}>
                      replay
                    </button>
                  </p>
                  {!result ? (
                    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={`Why was question ${i + 1} hard?`}>
                      {MISS_OPTIONS.map((m) => (
                        <button
                          key={m.value}
                          role="radio"
                          aria-checked={reasons[i] === m.value}
                          onClick={() => setReasons((r) => r.map((x, j) => (j === i ? m.value : x)))}
                          className={cn("rounded-full border px-2.5 py-1 text-xs", reasons[i] === m.value && "border-primary bg-primary text-primary-foreground")}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </li>
          ))}
        </ol>

        {!submitted ? (
          <Button onClick={() => setSubmitted(true)} disabled={!allAnswered} className="self-start">
            Check answers
          </Button>
        ) : !result ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm text-muted-foreground">For each missed question, pick what made it hard (it shapes your future practice), then save.</p>
            <Button onClick={submit} disabled={saving} className="self-start">
              {saving ? <Loader2 className="animate-spin" /> : null} Save result
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-3 rounded-lg border p-4">
            <p className="text-lg font-semibold">
              {result.correct}/{result.total} correct ({Math.round(result.score)}%)
            </p>
            {result.mainDifficulty && result.mainDifficulty !== "other" ? (
              <p className="text-sm">
                Main difficulty:{" "}
                {result.mainDifficulty === "vocabulary"
                  ? "vocabulary. Save the new expressions below."
                  : result.mainDifficulty === "connected_speech"
                    ? "connected speech. Try Shadowing → Linking and Reductions."
                    : "speed. Replay at 0.9×, then at 1×."}
              </p>
            ) : null}
            {usedTranscript || speed < 1 ? (
              <p className="text-xs text-muted-foreground">Noted: you used {[usedTranscript && "the transcript", speed < 1 && `${speed}× speed`].filter(Boolean).join(" and ")}.</p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <Button onClick={onNew}><RotateCcw /> New exercise</Button>
            </div>
          </div>
        )}
      </Card>

      {ex.vocabulary.length ? (
        <Card className="gap-3">
          <p className="font-semibold">Expressions from this dialogue</p>
          <ul className="flex flex-col gap-2">
            {ex.vocabulary.map((v) => (
              <li key={v.expression} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>
                  <span className="font-semibold">{v.expression}</span> <span className="text-muted-foreground">: {v.meaning}</span>
                </span>
                <Button size="sm" variant="outline" disabled={savedWords.has(v.expression)} onClick={() => saveWord(v)}>
                  <Plus /> {savedWords.has(v.expression) ? "Saved" : "Save"}
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
