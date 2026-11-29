import { Lightbulb, MessageSquareQuote, Ruler, Sparkles, Target } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import type { FeedbackReport } from "@/lib/analysis/report";
import type { AnalysisMistake } from "@/lib/analysis/schema";
import { cn } from "@/lib/utils";

const SCORE_LABELS: Record<string, string> = {
  fluency: "Fluency",
  grammar_accuracy: "Grammar accuracy",
  vocabulary_range: "Vocabulary range",
  naturalness: "Naturalness",
  coherence: "Coherence",
  elaboration: "Elaboration",
};

const SEVERITY: Record<AnalysisMistake["severity"], { label: string; variant: "destructive" | "warning" | "secondary" | "outline" }> = {
  error: { label: "Error", variant: "destructive" },
  unnatural: { label: "Unnatural", variant: "warning" },
  optional: { label: "Optional upgrade", variant: "secondary" },
  acceptable_informal: { label: "Fine informally", variant: "outline" },
};

/** Full post-conversation feedback. AI judgments and measured facts are labeled separately. */
export function FeedbackReportView({ report }: { report: FeedbackReport }) {
  const { analysis: a, metrics: m } = report;
  return (
    <div className="flex flex-col gap-4 text-left">
      <Card className="gap-3 border-primary/30 bg-primary/5">
        <div className="flex items-start gap-3">
          <MessageSquareQuote className="mt-0.5 size-5 shrink-0 text-primary" />
          <div className="flex flex-col gap-2">
            <p className="font-medium">{a.coach_note}</p>
            <p className="text-sm text-muted-foreground">{a.summary}</p>
          </div>
        </div>
      </Card>

      {a.mistakes.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Important mistakes</CardTitle>
            <span className="text-xs text-muted-foreground">{a.mistakes.length}</span>
          </CardHeader>
          <ol className="flex flex-col divide-y">
            {a.mistakes.map((mk, i) => (
              <li key={i} className="flex flex-col gap-2 py-4 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={SEVERITY[mk.severity].variant}>{SEVERITY[mk.severity].label}</Badge>
                  <span className="text-xs text-muted-foreground">{mk.category.replace(/_/g, " ")}</span>
                </div>
                <p className="text-sm text-muted-foreground line-through decoration-destructive/60">{mk.original}</p>
                <p className="text-sm font-medium">✓ {mk.corrected}</p>
                <p className="text-sm">
                  <span className="text-muted-foreground">Sounds natural: </span>
                  <span className="font-medium text-primary">&ldquo;{mk.natural_alternative}&rdquo;</span>
                </p>
                <p className="text-sm text-muted-foreground">{mk.explanation}</p>
                {mk.explanation_fa ? (
                  <p dir="rtl" lang="fa" className="text-sm text-muted-foreground">{mk.explanation_fa}</p>
                ) : null}
                <p className="flex items-start gap-2 rounded-lg bg-muted p-2.5 text-sm">
                  <Target className="mt-0.5 size-4 shrink-0 text-primary" />
                  <span><span className="font-medium">Practice: </span>{mk.practice_exercise}</span>
                </p>
              </li>
            ))}
          </ol>
        </Card>
      ) : (
        <Card>
          <CardTitle>Important mistakes</CardTitle>
          <CardDescription>No significant mistakes in this conversation.</CardDescription>
        </Card>
      )}

      {a.expressions.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Expressions to start using</CardTitle>
            <Sparkles className="size-4 text-muted-foreground" />
          </CardHeader>
          <ul className="grid gap-3 sm:grid-cols-2">
            {a.expressions.map((e) => (
              <li key={e.expression} className="flex flex-col gap-1 rounded-lg border p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{e.expression}</span>
                  <Badge variant="secondary">{e.register}</Badge>
                  <Badge variant="outline">{e.difficulty}</Badge>
                  {e.used_by_learner ? <Badge variant="success">You used it ✓</Badge> : null}
                </div>
                <p className="text-sm text-muted-foreground">{e.meaning}</p>
                {e.meaning_fa ? <p dir="rtl" lang="fa" className="text-sm text-muted-foreground">{e.meaning_fa}</p> : null}
                <p className="text-sm italic">&ldquo;{e.example}&rdquo;</p>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">Added to your vocabulary library with a review scheduled for tomorrow.</p>
        </Card>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Speaking performance</CardTitle>
            <Badge variant="secondary">AI estimate · this conversation</Badge>
          </CardHeader>
          <ul className="flex flex-col gap-3">
            {Object.entries(a.scores).map(([k, v]) => (
              <li key={k} className="flex flex-col gap-1">
                <div className="flex items-baseline justify-between text-sm">
                  <span>{SCORE_LABELS[k] ?? k}</span>
                  <span className="tabular-nums font-medium">{Math.round(v.score)}</span>
                </div>
                <Progress value={v.score} />
                <p className="text-xs text-muted-foreground">{v.rationale}</p>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">
            ~50 ≈ solid B2, ~70 ≈ C1, ~90 ≈ C2. One conversation is limited evidence; trends need several sessions.
            Pronunciation isn&apos;t assessed from transcripts.
          </p>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Measured</CardTitle>
            <Ruler className="size-4 text-muted-foreground" />
          </CardHeader>
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <Metric label="Your words" value={m.userWords} />
            <Metric label="Your turns" value={m.userTurns} />
            <Metric label="Words per turn" value={m.avgWordsPerTurn ?? "–"} />
            <Metric label="Longest turn" value={`${m.longestTurnWords} words`} />
            <Metric label="Your share of talk" value={m.talkShare === null ? "–" : `${Math.round(m.talkShare * 100)}%`} />
            <Metric label="Lexical variety" value={m.lexicalVariety ?? "–"} />
            <Metric
              label="Response time (median)"
              value={m.medianResponseLatencyMs === null ? "–" : `${(m.medianResponseLatencyMs / 1000).toFixed(1)}s`}
              hint="approximate"
            />
            <Metric label="Sentence complexity" value={a.sentence_complexity} />
          </dl>
          {overused(a.repetitive_expressions, m.repeatedPhrases).length ? (
            <p className="text-sm">
              <span className="text-muted-foreground">Overused: </span>
              {overused(a.repetitive_expressions, m.repeatedPhrases).join(" · ")}
            </p>
          ) : null}
        </Card>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <ListCard title="Strengths" items={a.strengths} tone="success" />
        <ListCard title="Work on" items={a.weak_areas} tone="warning" />
      </div>

      <Card className="flex-row items-start gap-3">
        <Lightbulb className="mt-0.5 size-5 shrink-0 text-warning" />
        <div className="flex flex-col gap-1">
          <CardTitle>Next conversation idea</CardTitle>
          <p className="text-sm">{a.tomorrow_topic}</p>
        </div>
      </Card>
      <p className="text-xs text-muted-foreground">
        Analysis by {report.provider === "gemini" ? "Gemini" : "OpenAI"} ({report.model}).
      </p>
    </div>
  );
}

/** Measured repeats (with counts) first, then AI-noted ones that aren't already listed. */
export function overused(aiNoted: string[], measured: { phrase: string; count: number }[]): string[] {
  const seen = new Set(measured.map((r) => r.phrase.toLowerCase().trim()));
  const extra = aiNoted.filter((p) => {
    const k = p.toLowerCase().trim().replace(/^["'“]|["'”]$/g, "");
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return [...measured.map((r) => `${r.phrase} ×${r.count}`), ...extra];
}

function Metric({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="flex flex-col">
      <dt className="text-xs text-muted-foreground">
        {label}
        {hint ? ` (${hint})` : ""}
      </dt>
      <dd className="font-medium tabular-nums">{value}</dd>
    </div>
  );
}

function ListCard({ title, items, tone }: { title: string; items: string[]; tone: "success" | "warning" }) {
  if (!items.length) return null;
  return (
    <Card>
      <CardTitle>{title}</CardTitle>
      <ul className="flex flex-col gap-1.5 text-sm">
        {items.map((s) => (
          <li key={s} className="flex gap-2">
            <span className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", tone === "success" ? "bg-success" : "bg-warning")} />
            {s}
          </li>
        ))}
      </ul>
    </Card>
  );
}
