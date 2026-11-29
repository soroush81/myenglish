import Link from "next/link";
import { SkillLine, StudyBars } from "@/components/progress/charts";
import { Badge } from "@/components/ui/badge";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Progress } from "@/components/ui/progress";
import { getProgressData } from "@/lib/data/progress";
import type { Range } from "@/lib/learning/progress";
import { cn, formatDuration } from "@/lib/utils";

export const metadata = { title: "Progress" };

export default async function ProgressPage({ searchParams }: PageProps<"/progress">) {
  const sp = await searchParams;
  const range: Range = sp.range === "month" ? "month" : "week";
  const d = await getProgressData(range);
  const periodLabel = range === "week" ? "last 7 days" : "last 30 days";

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Progress</h1>
          <p className="text-sm text-muted-foreground">
            {range === "week" ? "Weekly" : "Monthly"} report · {periodLabel}. Only measured data; your level never changes from study time alone.
          </p>
        </div>
        <nav aria-label="Report period" className="flex rounded-xl bg-muted p-1">
          {(["week", "month"] as const).map((r) => (
            <Link
              key={r}
              href={r === "week" ? "/progress" : "/progress?range=month"}
              aria-current={range === r ? "page" : undefined}
              className={cn("rounded-lg px-4 py-1.5 text-sm font-medium text-muted-foreground", range === r && "bg-card text-foreground shadow-xs")}
            >
              {r === "week" ? "Week" : "Month"}
            </Link>
          ))}
        </nav>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Study time" value={formatDuration(d.minutes * 60)} hint={d.minutesChange === null ? "no earlier data to compare" : `${d.minutesChange >= 0 ? "+" : ""}${d.minutesChange}% vs previous ${range}`} />
        <Stat label="Daily consistency" value={`${d.consistency.activeDays}/${d.consistency.days} days`} hint="days with ≥ 15 minutes of practice" />
        <Stat
          label="Review recall"
          value={d.vocabulary.retention.status === "ok" ? `${d.vocabulary.retention.percent}%` : "Insufficient data"}
          hint={d.vocabulary.retention.status === "ok" ? `${d.vocabulary.retention.count} reviews` : `${d.vocabulary.retention.count} of ${d.vocabulary.retention.needed} reviews needed`}
        />
        <Stat label="Listening accuracy" value={d.listening ? `${d.listening.avg}%` : "No exercises"} hint={d.listening ? `${d.listening.exercises} exercises` : periodLabel} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Study time per day</CardTitle>
          <span className="text-xs text-muted-foreground">minutes of real, active practice</span>
        </CardHeader>
        {d.minutes === 0 ? <EmptyState title="No practice recorded in this period" /> : <StudyBars series={d.series} />}
      </Card>

      <section aria-labelledby="skills" className="flex flex-col gap-3">
        <h2 id="skills" className="text-lg font-semibold">Skills</h2>
        <p className="text-sm text-muted-foreground">Last 90 days, daily averages. A trend appears after 3 measurements. Dashed lines: ~50 ≈ B2, ~70 ≈ C1, ~90 ≈ C2.</p>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {d.tracks.map((t) => (
            <Card key={t.key} className="gap-2">
              <CardHeader>
                <CardTitle>{t.label}</CardTitle>
                {t.track.status === "ok" ? (
                  <span className="text-lg font-semibold tabular-nums">{t.track.latest}</span>
                ) : null}
              </CardHeader>
              {t.track.status === "ok" ? (
                <>
                  <SkillLine points={t.track.points} label={t.label} />
                  <p className="text-xs text-muted-foreground">
                    {t.track.change >= 0 ? "+" : ""}
                    {t.track.change} since first · {t.track.count} measurements · {t.source}
                  </p>
                </>
              ) : (
                <div className="flex flex-col gap-2 py-2">
                  <p className="text-sm font-medium">Insufficient data</p>
                  <Progress value={(t.track.count / t.track.needed) * 100} aria-label={`${t.label}: measurements collected`} />
                  <p className="text-xs text-muted-foreground">
                    {t.track.count} of {t.track.needed} measurements · {t.source}
                  </p>
                </div>
              )}
            </Card>
          ))}
          <Card className="gap-2">
            <CardTitle>Daily consistency</CardTitle>
            <p className="text-2xl font-semibold tabular-nums">{d.consistency.percent}%</p>
            <CardDescription>
              {d.consistency.activeDays} of {d.consistency.days} days ({periodLabel}) with at least 15 minutes.
            </CardDescription>
          </Card>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Mistakes</CardTitle>
            <span className="text-xs text-muted-foreground">{d.mistakes.newInPeriod} new · {periodLabel}</span>
          </CardHeader>
          {Object.keys(d.mistakes.byCategory).length ? (
            <ul className="flex flex-wrap gap-2">
              {Object.entries(d.mistakes.byCategory)
                .sort((a, b) => b[1] - a[1])
                .map(([c, n]) => (
                  <li key={c}><Badge variant="secondary">{c.replace(/_/g, " ")} · {n}</Badge></li>
                ))}
            </ul>
          ) : null}
          {d.mistakes.recurring.length ? (
            <ul className="flex flex-col gap-2 text-sm">
              <li className="text-xs font-medium text-muted-foreground">Most frequent</li>
              {d.mistakes.recurring.map((m) => (
                <li key={m.id} className="flex flex-wrap items-baseline gap-2">
                  <Badge variant={m.resolved_at ? "success" : "destructive"}>×{m.occurrences}{m.resolved_at ? " · fixed" : ""}</Badge>
                  <span className="text-muted-foreground line-through">{m.original_text}</span>
                  <span>→ {m.corrected_text}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No recurring mistakes yet.</p>
          )}
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Vocabulary</CardTitle>
            <span className="text-xs text-muted-foreground">{d.vocabulary.newInPeriod} new · {periodLabel}</span>
          </CardHeader>
          <p className="text-sm">
            {d.vocabulary.total} expressions · <span className="font-medium">{d.vocabulary.activelyUsed}</span> used correctly in your own sentences or speech
          </p>
          <ul className="flex flex-col gap-2">
            {d.vocabulary.mastery.map((m) => (
              <li key={m.status} className="flex items-center gap-3 text-sm">
                <span className="w-20 capitalize text-muted-foreground">{m.status}</span>
                <Progress value={d.vocabulary.total ? (m.count / d.vocabulary.total) * 100 : 0} className="flex-1" aria-label={`${m.status} expressions`} />
                <span className="w-8 text-right tabular-nums">{m.count}</span>
              </li>
            ))}
          </ul>
          {d.listening?.byLevel.length ? (
            <p className="text-xs text-muted-foreground">
              Listening by level: {d.listening.byLevel.map((l) => `L${l.level} ${l.avg}% (${l.count})`).join(" · ")}
            </p>
          ) : null}
        </Card>
      </div>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <Card className="gap-1">
      <CardDescription>{label}</CardDescription>
      <p className="text-2xl font-semibold tabular-nums">{value}</p>
      <p className="text-xs text-muted-foreground">{hint}</p>
    </Card>
  );
}
