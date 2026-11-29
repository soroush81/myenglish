import { ArrowRight, BookOpen, CalendarClock, Check, Flame, Play, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Progress } from "@/components/ui/progress";
import { getDashboardData, type DashboardData } from "@/lib/data/dashboard";
import { nextBlock } from "@/lib/learning/curriculum";
import { STREAK_MIN_SECONDS } from "@/lib/learning/stats";
import { cn, formatDuration } from "@/lib/utils";

export const metadata: Metadata = { title: "Today" };

const BLOCK_COLOR: Record<string, string> = {
  speaking: "bg-skill-speaking",
  listening: "bg-skill-listening",
  shadowing: "bg-skill-shadowing",
  expressions: "bg-skill-expressions",
  recall: "bg-skill-recall",
};

export default async function DashboardPage() {
  const data = await getDashboardData();
  const greeting = data.displayName ? `Hey ${data.displayName}` : "Hey there";

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <p className="text-sm text-muted-foreground">{formatDate(data.today)}</p>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{greeting}. Ready to talk?</h1>
      </header>

      {data.loadError ? (
        <div role="alert" className="flex items-center gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
          <TriangleAlert className="size-4 text-warning" /> {data.loadError}
        </div>
      ) : null}

      <TodayCard data={data} />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StreakCard data={data} />
        <SkillCard title="Speaking" href="/progress" progress={data.speaking} color="bg-skill-speaking" />
        <SkillCard title="Listening" href="/progress" progress={data.listening} color="bg-skill-listening" />
        <ReviewsCard data={data} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <MistakesCard data={data} />
        <VocabularyCard data={data} />
      </div>
    </div>
  );
}

function TodayCard({ data }: { data: DashboardData }) {
  const next = nextBlock(data.blocks);
  const pct = Math.round((Math.min(data.todaySeconds, data.goalSeconds) / data.goalSeconds) * 100);
  const allDone = next === null;
  const cta = data.resumableSessionId ? "Resume session" : data.todaySeconds > 0 ? "Continue today's session" : "Start session";

  return (
    <Card className="gap-6 p-6 sm:p-8">
      <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-col gap-2">
          <CardDescription>Today&apos;s learning session · 60 minutes</CardDescription>
          <p className="text-xl font-semibold tracking-tight">
            {allDone ? "Done for today. Great work." : `Up next: ${next.label}`}
          </p>
          <p className="text-sm text-muted-foreground">
            {allDone
              ? "Come back tomorrow, or do a free conversation if you have energy left."
              : `${next.description} · ${formatDuration(next.plannedSeconds - next.doneSeconds)} left in this block`}
          </p>
        </div>
        <Button asChild size="xl" className="w-full md:w-auto">
          <Link href={allDone ? "/speaking" : "/session"}>
            <Play className="fill-current" /> {allDone ? "Free conversation" : cta}
          </Link>
        </Button>
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between text-sm">
          <span className="font-medium">Daily progress</span>
          <span className="tabular-nums text-muted-foreground">
            {formatDuration(data.todaySeconds)} / {formatDuration(data.goalSeconds)} · {pct}%
          </span>
        </div>
        {/* Segmented bar: one segment per block, sized by planned minutes, filled by real tracked time. */}
        <div className="flex h-2.5 gap-1" aria-hidden>
          {data.blocks.map((b) => (
            <div key={b.activity} className="h-full overflow-hidden rounded-full bg-muted" style={{ flex: b.minutes }}>
              <div className={cn("h-full rounded-full", BLOCK_COLOR[b.activity])} style={{ width: `${b.ratio * 100}%` }} />
            </div>
          ))}
        </div>
        <ul className="grid grid-cols-2 gap-x-4 gap-y-2 pt-2 text-sm sm:grid-cols-5">
          {data.blocks.map((b) => (
            <li key={b.activity} className="flex items-center gap-2">
              <span className={cn("size-2 shrink-0 rounded-full", BLOCK_COLOR[b.activity])} />
              <span className={cn("truncate", b.complete && "text-muted-foreground line-through")}>{b.label}</span>
              <span className="ml-auto tabular-nums text-muted-foreground sm:ml-0">
                {b.complete ? <Check className="size-4 text-success" aria-label="complete" /> : `${Math.floor(b.doneSeconds / 60)}/${b.minutes}m`}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}

function StreakCard({ data }: { data: DashboardData }) {
  const { streak } = data;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Weekly streak</CardTitle>
        <Flame className={cn("size-4", streak.current > 0 ? "text-warning" : "text-muted-foreground")} />
      </CardHeader>
      <p className="text-3xl font-semibold tabular-nums">
        {streak.current} <span className="text-base font-normal text-muted-foreground">{streak.current === 1 ? "day" : "days"}</span>
      </p>
      <div className="flex justify-between gap-1" role="list" aria-label="Last 7 days">
        {streak.week.map((d) => (
          <div key={d.date} role="listitem" className="flex flex-col items-center gap-1" title={`${d.date}: ${formatDuration(d.totalSeconds)}`}>
            <span className={cn("size-6 rounded-md border", d.counts ? "border-transparent bg-warning" : d.totalSeconds > 0 ? "bg-warning/25" : "bg-muted")} />
            <span className="text-[10px] text-muted-foreground">{weekday(d.date)}</span>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">A day counts after {STREAK_MIN_SECONDS / 60} minutes of real practice.</p>
    </Card>
  );
}

function SkillCard({ title, href, progress, color }: { title: string; href: string; progress: DashboardData["speaking"]; color: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title} progress</CardTitle>
        <Link href={href} className="text-xs text-muted-foreground hover:text-foreground">Details</Link>
      </CardHeader>
      {progress.status === "insufficient" ? (
        <div className="flex flex-1 flex-col justify-center gap-2">
          <p className="text-sm font-medium">Insufficient data</p>
          <Progress value={(progress.count / progress.needed) * 100} indicatorClassName={color} aria-label={`${title}: assessments collected`} />
          <p className="text-xs text-muted-foreground">
            {progress.count} of {progress.needed} assessments needed before a score is shown.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <p className="text-3xl font-semibold tabular-nums">
            {progress.latest}
            <span className="text-base font-normal text-muted-foreground">/100</span>
          </p>
          <Progress value={progress.latest} indicatorClassName={color} aria-label={`${title} score`} />
          <p className="text-xs text-muted-foreground">
            {progress.delta === null
              ? `Average of last ${Math.min(progress.count, 5)}: ${progress.average}`
              : `${progress.delta >= 0 ? "+" : ""}${progress.delta} vs previous 3 sessions`}{" "}
            · {progress.confidence} confidence
          </p>
        </div>
      )}
    </Card>
  );
}

function ReviewsCard({ data }: { data: DashboardData }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Upcoming reviews</CardTitle>
        <CalendarClock className="size-4 text-muted-foreground" />
      </CardHeader>
      <p className="text-3xl font-semibold tabular-nums">
        {data.reviews.dueNow} <span className="text-base font-normal text-muted-foreground">due now</span>
      </p>
      <p className="text-xs text-muted-foreground">{data.reviews.dueThisWeek} more in the next 7 days</p>
      <Button asChild variant="outline" size="sm" className="mt-auto" disabled={data.reviews.dueNow === 0}>
        <Link href="/vocabulary?mode=review">
          Review now <ArrowRight />
        </Link>
      </Button>
    </Card>
  );
}

const SEVERITY_LABEL = { error: "Error", unnatural: "Unnatural", optional: "Optional", acceptable_informal: "Informal OK" } as const;

function MistakesCard({ data }: { data: DashboardData }) {
  return (
    <Card className="lg:col-span-2">
      <CardHeader>
        <CardTitle>Recent mistakes</CardTitle>
        <Link href="/history" className="text-xs text-muted-foreground hover:text-foreground">All history</Link>
      </CardHeader>
      {data.recentMistakes.length === 0 ? (
        <EmptyState icon={<Check />} title="No mistakes recorded yet">
          After your first conversation, Alex&apos;s analysis lists the corrections that matter most here.
        </EmptyState>
      ) : (
        <ul className="flex flex-col divide-y">
          {data.recentMistakes.map((m) => (
            <li key={m.id} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={m.severity === "error" ? "destructive" : "warning"}>{SEVERITY_LABEL[m.severity]}</Badge>
                {m.occurrences > 1 ? <Badge variant="secondary">×{m.occurrences}</Badge> : null}
              </div>
              <p className="text-sm text-muted-foreground line-through decoration-destructive/60">{m.original_text}</p>
              <p className="text-sm font-medium">{m.corrected_text}</p>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function VocabularyCard({ data }: { data: DashboardData }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Vocabulary learned</CardTitle>
        <BookOpen className="size-4 text-muted-foreground" />
      </CardHeader>
      {data.vocabulary.total === 0 ? (
        <EmptyState title="Your library is empty">Expressions from conversations and listening are saved here.</EmptyState>
      ) : (
        <>
          <p className="text-3xl font-semibold tabular-nums">
            {data.vocabulary.total} <span className="text-base font-normal text-muted-foreground">expressions</span>
          </p>
          <p className="text-xs text-muted-foreground">+{data.vocabulary.thisWeek} this week</p>
          <Button asChild variant="outline" size="sm" className="mt-auto">
            <Link href="/vocabulary">
              Open library <ArrowRight />
            </Link>
          </Button>
        </>
      )}
    </Card>
  );
}

function formatDate(isoDate: string) {
  return new Date(`${isoDate}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
}

function weekday(isoDate: string) {
  return new Date(`${isoDate}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "narrow", timeZone: "UTC" });
}
