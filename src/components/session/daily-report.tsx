import { Badge } from "@/components/ui/badge";
import { Card, CardTitle } from "@/components/ui/card";
import type { DailyData } from "@/lib/data/daily";
import { formatDuration } from "@/lib/utils";
import Link from "next/link";

const SCORE_LABELS: Record<string, string> = {
  fluency: "Fluency", grammar_accuracy: "Grammar", vocabulary_range: "Vocabulary", naturalness: "Naturalness", coherence: "Coherence", elaboration: "Elaboration",
};

/** End-of-day report built from today's stored records. Sections without data say so. */
export function DailyReport({ report, totalSeconds }: { report: DailyData["report"]; totalSeconds: number }) {
  return (
    <div className="flex flex-col gap-4">
      <Section n={1} title="What we practiced">
        {report.practiced.length ? (
          <ul className="flex flex-wrap gap-2">
            {report.practiced.map((p) => (
              <li key={p.label}>
                <Badge variant="secondary">
                  {p.label}: {formatDuration(p.seconds)} / {formatDuration(p.planned)}
                </Badge>
              </li>
            ))}
            <li><Badge>Total {formatDuration(totalSeconds)}</Badge></li>
          </ul>
        ) : (
          <Empty>No practice recorded yet today.</Empty>
        )}
      </Section>

      <Section n={2} title="Important mistakes">
        {report.mistakes.length ? (
          <ul className="flex flex-col gap-2 text-sm">
            {report.mistakes.map((m) => (
              <li key={m.id} className="flex flex-col">
                <span className="text-muted-foreground line-through">{m.original_text}</span>
                <span>
                  {m.corrected_text}
                  {m.natural_alternative ? <span className="text-muted-foreground"> · natural: &ldquo;{m.natural_alternative}&rdquo;</span> : null}
                  {m.occurrences > 1 ? <Badge variant="destructive" className="ml-2">×{m.occurrences}</Badge> : null}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No mistakes recorded today (they come from analyzed conversations).</Empty>
        )}
      </Section>

      <Section n={3} title="Useful expressions">
        {report.expressions.length ? (
          <ul className="flex flex-col gap-1.5 text-sm">
            {report.expressions.map((e) => (
              <li key={e.id}>
                <span className="font-semibold">{e.expression}</span> <span className="text-muted-foreground">: {e.meaning}</span>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No new expressions saved today.</Empty>
        )}
      </Section>

      <Section n={4} title="Speaking performance">
        {report.speaking ? (
          <div className="flex flex-col gap-2 text-sm">
            <p className="text-muted-foreground">
              Latest of {report.speaking.conversations} analyzed conversation{report.speaking.conversations > 1 ? "s" : ""} today (AI estimate):
            </p>
            <ul className="flex flex-wrap gap-2">
              {Object.entries(report.speaking.scores).map(([k, v]) => (
                <li key={k}><Badge variant="outline">{SCORE_LABELS[k] ?? k} {v}</Badge></li>
              ))}
            </ul>
            {report.speaking.strengths.length ? <p>Strengths: {report.speaking.strengths.join("; ")}</p> : null}
          </div>
        ) : (
          <Empty>No analyzed conversation today.</Empty>
        )}
      </Section>

      <Section n={5} title="Listening performance">
        {report.listening ? (
          <p className="text-sm">
            {report.listening.exercises} exercise{report.listening.exercises > 1 ? "s" : ""}, average comprehension {report.listening.avgScore}%.
          </p>
        ) : (
          <Empty>No listening exercises completed today.</Empty>
        )}
      </Section>

      <Section n={6} title="Weak areas">
        {report.weakAreas.length ? (
          <ul className="list-disc pl-5 text-sm">{report.weakAreas.map((w) => <li key={w}>{w}</li>)}</ul>
        ) : (
          <Empty>Not enough analyzed speaking today to say.</Empty>
        )}
      </Section>

      <Section n={7} title="Recommended review">
        <p className="text-sm">
          {report.dueReviews > 0 ? (
            <>
              {report.dueReviews} item{report.dueReviews > 1 ? "s" : ""} due.{" "}
              <Link className="text-primary underline-offset-4 hover:underline" href="/session?block=recall">Review now</Link>
            </>
          ) : (
            "Nothing due right now."
          )}
        </p>
      </Section>

      <Section n={8} title="Tomorrow's suggested topic">
        {report.tomorrowTopic ? <p className="text-sm">{report.tomorrowTopic}</p> : <Empty>Have a conversation with Alex to get a personalized suggestion.</Empty>}
      </Section>
    </div>
  );
}

function Section({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <Card className="gap-3">
      <CardTitle>
        <span className="mr-2 text-muted-foreground">{n}.</span>
        {title}
      </CardTitle>
      {children}
    </Card>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}
