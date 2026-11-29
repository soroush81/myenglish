"use client";

import * as Collapsible from "@radix-ui/react-collapsible";
import {
  ChevronDown,
  CircleAlert,
  Loader2,
  Mic,
  MicOff,
  PhoneOff,
  RotateCcw,
  Send,
  Sparkles,
  WifiOff,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { SPEAKING_LEVEL } from "@/lib/voice/audio-level";
import type { Turn } from "@/lib/voice/conversation-model";
import { MAX_RECONNECT_ATTEMPTS } from "@/lib/voice/conversation-model";
import { cn, formatDuration } from "@/lib/utils";
import { SessionFeedback } from "@/components/feedback/session-feedback";
import { useVoiceConversation, type VoiceMode } from "./use-voice-conversation";

/** mode: the voice provider to use, "demo" for the simulated engine, or null when no provider key is configured. */
export function ConversationScreen({ mode }: { mode: VoiceMode | null }) {
  if (!mode) return <NotConfigured />;
  return <Conversation mode={mode} />;
}

function NotConfigured() {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">Speaking with Alex</h1>
      <Card className="items-center gap-6 py-10">
        <SetupPanel />
      </Card>
    </div>
  );
}

function Conversation({ mode }: { mode: VoiceMode }) {
  const v = useVoiceConversation(mode);
  const userSpeaking = !v.muted && v.micLevel > SPEAKING_LEVEL;
  const coachSpeaking = v.coachSpeaking || v.coachLevel > SPEAKING_LEVEL;
  const active = v.phase === "live" || v.phase === "reconnecting";
  const busy = v.phase === "requesting-mic" || v.phase === "connecting" || v.phase === "ending";

  const status =
    v.phase === "idle" ? "Ready when you are"
    : v.phase === "requesting-mic" ? "Allow microphone access…"
    : v.phase === "connecting" ? "Connecting to Alex…"
    : v.phase === "reconnecting" ? `Connection dropped. Reconnecting (${v.reconnectAttempt}/${MAX_RECONNECT_ATTEMPTS})…`
    : v.phase === "ending" ? "Saving your conversation…"
    : v.phase === "ended" ? "Conversation ended"
    : v.phase === "error" ? "Something went wrong"
    : v.muted ? "You're muted"
    : coachSpeaking ? "Alex is speaking (just talk to interrupt)"
    : userSpeaking ? "You're speaking…"
    : "Listening…";

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Speaking with Alex</h1>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            {mode === "demo" ? (
              <Badge variant="warning"><Sparkles className="size-3" /> Simulated demo (not AI)</Badge>
            ) : (
              <Badge>Live · {mode === "gemini" ? "Gemini" : "GPT-Live"}</Badge>
            )}
            {v.topicLabel ? <span>{v.topicLabel}</span> : null}
          </div>
        </div>
        {active || v.phase === "ending" ? (
          <div className="tabular-nums text-sm text-muted-foreground" aria-label="Conversation time">
            {formatClock(v.elapsedSeconds)}
            {v.maxSessionSeconds ? ` / ${formatClock(v.maxSessionSeconds)}` : null}
          </div>
        ) : null}
      </header>

      {!v.online ? (
        <Banner icon={<WifiOff />} tone="warning">You&apos;re offline. The conversation will reconnect when your connection returns.</Banner>
      ) : null}
      {v.notice ? <Banner tone="info">{v.notice}</Banner> : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Card className="items-center gap-6 py-10">
          {v.phase === "ended" && v.summary ? (
            <Summary summary={v.summary} onRestart={v.start} />
          ) : v.phase === "error" && v.error ? (
            <ErrorPanel error={v.error} mode={mode} onRetry={v.start} />
          ) : (
            <>
              <Orb
                phase={v.phase}
                level={coachSpeaking ? v.coachLevel : v.micLevel}
                tone={coachSpeaking ? "coach" : userSpeaking ? "user" : "idle"}
                muted={v.muted}
                onStart={v.start}
                busy={busy}
              />
              <p role="status" aria-live="polite" className="min-h-6 text-center text-base font-medium">
                {status}
              </p>
              {v.phase === "idle" ? (
                <p className="max-w-sm text-center text-sm text-muted-foreground">
                  {mode === "demo"
                    ? "Scripted demo using your browser's own voice. Nothing is sent to OpenAI or saved."
                    : `Just talk naturally; no buttons needed between turns. Your voice streams to ${mode === "gemini" ? "Google (Gemini)" : "OpenAI"} for the conversation; only the transcript is saved, never the audio.`}
                </p>
              ) : null}
              {active ? (
                <div className="flex items-center gap-3">
                  <Button
                    variant={v.muted ? "destructive" : "outline"}
                    size="lg"
                    onClick={v.toggleMute}
                    aria-pressed={v.muted}
                    aria-label={v.muted ? "Unmute microphone" : "Mute microphone"}
                  >
                    {v.muted ? <MicOff /> : <Mic />} {v.muted ? "Unmute" : "Mute"}
                  </Button>
                  <Button variant="secondary" size="lg" onClick={v.end}>
                    <PhoneOff /> End
                  </Button>
                </div>
              ) : null}
              {active && v.canType ? <TypeReply onSend={v.sendText} /> : null}
            </>
          )}
        </Card>

        <TranscriptPanel turns={v.model.turns} />
      </div>

      {v.phase === "ended" && v.summary?.persisted && v.summary.learningSessionId && v.summary.stats.turns > 0 ? (
        <section aria-labelledby="feedback-heading" className="flex flex-col gap-3">
          <h2 id="feedback-heading" className="text-xl font-semibold tracking-tight">Alex&apos;s feedback</h2>
          <SessionFeedback sessionId={v.summary.learningSessionId} />
        </section>
      ) : null}
    </div>
  );
}

function Orb({
  phase,
  level,
  tone,
  muted,
  onStart,
  busy,
}: {
  phase: string;
  level: number;
  tone: "coach" | "user" | "idle";
  muted: boolean;
  onStart: () => void;
  busy: boolean;
}) {
  const scale = 1 + Math.min(level, 1) * 0.18;
  if (phase === "idle") {
    return (
      <button
        type="button"
        onClick={onStart}
        className="group grid size-40 place-items-center rounded-full bg-primary text-primary-foreground shadow-xl shadow-primary/25 transition-transform hover:scale-[1.03] focus-visible:ring-4 focus-visible:ring-ring/40 focus-visible:outline-none sm:size-48"
        aria-label="Start conversation"
      >
        <span className="flex flex-col items-center gap-2">
          <Mic className="size-10" />
          <span className="text-sm font-medium">Start talking</span>
        </span>
      </button>
    );
  }
  return (
    <div className="relative grid size-40 place-items-center sm:size-48" aria-hidden>
      <div
        className={cn(
          "absolute inset-0 rounded-full transition-transform duration-100",
          tone === "coach" ? "bg-primary/25" : tone === "user" ? "bg-success/25" : "bg-muted",
        )}
        style={{ transform: `scale(${scale})` }}
      />
      <div
        className={cn(
          "relative grid size-28 place-items-center rounded-full text-white shadow-lg transition-colors sm:size-32",
          muted ? "bg-muted-foreground" : tone === "coach" ? "bg-primary" : tone === "user" ? "bg-success" : "bg-primary/70",
        )}
      >
        {busy ? <Loader2 className="size-10 animate-spin" /> : muted ? <MicOff className="size-10" /> : <span className="text-3xl font-semibold">A</span>}
      </div>
    </div>
  );
}

function TranscriptPanel({ turns }: { turns: Turn[] }) {
  const [open, setOpen] = useState(true);
  const scrollRef = useRef<HTMLDivElement>(null);
  const last = turns.at(-1);
  useEffect(() => {
    // Scroll only the transcript itself, never the page (keeps the mic controls in view on phones).
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [turns.length, last?.text]);

  return (
    <Collapsible.Root open={open} onOpenChange={setOpen} asChild>
      <Card className="max-h-[45vh] min-h-0 gap-3 p-4 lg:max-h-[70vh]">
        <Collapsible.Trigger className="flex w-full items-center justify-between text-sm font-semibold">
          <span>Transcript {turns.length ? <span className="font-normal text-muted-foreground">({turns.filter((t) => t.final).length})</span> : null}</span>
          <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} />
        </Collapsible.Trigger>
        <Collapsible.Content ref={scrollRef} className="min-h-0 overflow-y-auto overscroll-contain">
          {turns.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">The live transcript appears here.</p>
          ) : (
            <ol className="flex flex-col gap-2" aria-label="Conversation transcript">
              {turns.map((t) => (
                <li
                  key={t.key}
                  className={cn(
                    "max-w-[88%] rounded-2xl px-3 py-2 text-sm",
                    t.speaker === "coach" ? "self-start rounded-bl-sm bg-muted" : "self-end rounded-br-sm bg-primary text-primary-foreground",
                    !t.final && "opacity-70",
                  )}
                >
                  <span className="sr-only">{t.speaker === "coach" ? "Alex: " : "You: "}</span>
                  {t.text}
                </li>
              ))}
            </ol>
          )}
        </Collapsible.Content>
      </Card>
    </Collapsible.Root>
  );
}

function TypeReply({ onSend }: { onSend: (t: string) => void }) {
  const [text, setText] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    onSend(text);
    setText("");
  };
  return (
    <form onSubmit={submit} className="flex w-full max-w-md gap-2">
      <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Type a reply (demo)" aria-label="Type a reply" />
      <Button type="submit" size="icon" aria-label="Send">
        <Send />
      </Button>
    </form>
  );
}

function Summary({ summary, onRestart }: { summary: NonNullable<ReturnType<typeof useVoiceConversation>["summary"]>; onRestart: () => void }) {
  const { stats } = summary;
  return (
    <div className="flex w-full max-w-md flex-col items-center gap-6 text-center">
      <div className="flex flex-col gap-1">
        <h2 className="text-xl font-semibold">Nice conversation</h2>
        <p className="text-sm text-muted-foreground">
          {summary.simulated ? "Simulated demo: nothing was saved." : summary.persisted ? "Transcript and practice time saved." : "Saving didn't complete."}
        </p>
      </div>
      <dl className="grid w-full grid-cols-3 gap-3">
        <Stat label="Time" value={formatDuration(summary.recordedSeconds ?? summary.activeSeconds)} />
        <Stat label="Your turns" value={String(stats.userTurns)} />
        <Stat label="You spoke" value={stats.userShare === null ? "–" : `${Math.round(stats.userShare * 100)}%`} hint={`${stats.userWords} words`} />
      </dl>
      <div className="flex flex-wrap justify-center gap-3">
        <Button onClick={onRestart}><RotateCcw /> New conversation</Button>
        <Button asChild variant="outline"><Link href="/dashboard">Back to today</Link></Button>
      </div>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-lg border p-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-lg font-semibold tabular-nums">{value}</dd>
      {hint ? <dd className="text-[11px] text-muted-foreground">{hint}</dd> : null}
    </div>
  );
}

function ErrorPanel({ error, mode, onRetry }: { error: { code: string; message: string }; mode: VoiceMode; onRetry: () => void }) {
  return (
    <div className="flex max-w-md flex-col items-center gap-4 text-center">
      <CircleAlert className="size-10 text-destructive" />
      <p role="alert" className="text-sm">{error.message}</p>
      <div className="flex flex-wrap justify-center gap-3">
        <Button onClick={onRetry}><RotateCcw /> Try again</Button>
        {mode !== "demo" && /not_configured|no_credits|rate_limited/.test(error.code) ? (
          <Button asChild variant="outline"><Link href="/speaking?demo=1">Try the simulated demo</Link></Button>
        ) : null}
      </div>
    </div>
  );
}

function SetupPanel() {
  return (
    <div className="flex max-w-md flex-col items-center gap-4 text-center">
      <CircleAlert className="size-10 text-warning" />
      <div className="flex flex-col gap-1">
        <h2 className="font-semibold">Live voice isn&apos;t set up yet</h2>
        <p className="text-sm text-muted-foreground">
          Add <code>GEMINI_API_KEY</code> (free tier, from aistudio.google.com) or <code>OPENAI_API_KEY</code> to the server
          environment (Vercel → Settings → Environment Variables) and redeploy. Keys stay on the server.
        </p>
      </div>
      <div className="flex flex-wrap justify-center gap-3">
        <Button asChild><Link href="/speaking?demo=1"><Sparkles /> Try the simulated demo</Link></Button>
        <Button asChild variant="outline"><Link href="/setup">Setup checklist</Link></Button>
      </div>
    </div>
  );
}

function Banner({ children, icon, tone }: { children: React.ReactNode; icon?: React.ReactNode; tone: "warning" | "info" }) {
  return (
    <div
      role="status"
      className={cn(
        "flex items-center gap-2 rounded-lg border p-3 text-sm [&_svg]:size-4",
        tone === "warning" ? "border-warning/40 bg-warning/10" : "border-primary/20 bg-primary/5",
      )}
    >
      {icon}
      {children}
    </div>
  );
}

function formatClock(seconds: number) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}
