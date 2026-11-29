import type { Activity, Skill } from "@/lib/db/types";
import { addDays } from "./curriculum";
import { MIN_ASSESSMENTS_FOR_TREND, STREAK_MIN_SECONDS } from "./stats";

/**
 * Pure aggregations for the Progress page. Every number comes from stored records;
 * anything below its minimum sample returns an explicit "insufficient" state.
 */

export type Range = "week" | "month";
export const RANGE_DAYS: Record<Range, number> = { week: 7, month: 30 };

export function rangeDates(range: Range, today: string): string[] {
  const n = RANGE_DAYS[range];
  return Array.from({ length: n }, (_, i) => addDays(today, i - (n - 1)));
}

type ProgressRow = { progress_date: string } & Record<`${Activity}_seconds`, number>;
const ACTIVITIES: Activity[] = ["speaking", "listening", "shadowing", "expressions", "recall"];

export function studySeries(rows: ProgressRow[], dates: string[]) {
  const by = new Map(rows.map((r) => [r.progress_date, r]));
  return dates.map((date) => {
    const r = by.get(date);
    const minutes = Object.fromEntries(ACTIVITIES.map((a) => [a, r ? Math.round(r[`${a}_seconds`] / 60) : 0])) as Record<Activity, number>;
    return { date, minutes, total: ACTIVITIES.reduce((s, a) => s + minutes[a], 0) };
  });
}

export function totalMinutes(series: ReturnType<typeof studySeries>) {
  return series.reduce((s, d) => s + d.total, 0);
}

/** Share of days in the period with at least the streak minimum of real practice. */
export function consistency(rows: ProgressRow[], dates: string[]) {
  const set = new Set(dates);
  const active = rows.filter(
    (r) => set.has(r.progress_date) && ACTIVITIES.reduce((s, a) => s + r[`${a}_seconds`], 0) >= STREAK_MIN_SECONDS,
  ).length;
  return { activeDays: active, days: dates.length, percent: Math.round((active / dates.length) * 100) };
}

export type SkillPoint = { date: string; score: number };
export type SkillTrack =
  | { status: "insufficient"; count: number; needed: number }
  | { status: "ok"; points: SkillPoint[]; latest: number; first: number; change: number; count: number };

/** Daily mean per skill (sorted by date). Requires MIN_ASSESSMENTS_FOR_TREND measurements. */
export function skillTrack(rows: { skill: string; score: number; assessed_at: string }[], skill: Skill | string, tz = "UTC"): SkillTrack {
  const own = rows.filter((r) => r.skill === skill);
  if (own.length < MIN_ASSESSMENTS_FOR_TREND) return { status: "insufficient", count: own.length, needed: MIN_ASSESSMENTS_FOR_TREND };
  const byDay = new Map<string, number[]>();
  for (const r of own) {
    const d = dayOf(r.assessed_at, tz);
    byDay.set(d, [...(byDay.get(d) ?? []), Number(r.score)]);
  }
  const points = [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, xs]) => ({ date, score: round1(xs.reduce((s, x) => s + x, 0) / xs.length) }));
  return { status: "ok", points, latest: points.at(-1)!.score, first: points[0].score, change: round1(points.at(-1)!.score - points[0].score), count: own.length };
}

/** Pronunciation intelligibility (% words understood) from shadowing attempts, as daily means. */
export function pronunciationTrack(attempts: { match_ratio: number | null; created_at: string }[], tz = "UTC"): SkillTrack {
  return skillTrack(
    attempts.filter((a) => a.match_ratio !== null).map((a) => ({ skill: "pronunciation", score: Number(a.match_ratio) * 100, assessed_at: a.created_at })),
    "pronunciation",
    tz,
  );
}

/** Latest-review outcome rate for items reviewed in the period (grade ≥ 3 = recalled). Needs 5 reviews. */
export function retention(reviews: { last_grade: number | null }[]) {
  const graded = reviews.filter((r) => r.last_grade != null); // ungraded rows never count as failures
  if (graded.length < 5) return { status: "insufficient" as const, count: graded.length, needed: 5 };
  const recalled = graded.filter((r) => (r.last_grade ?? 0) >= 3).length;
  return { status: "ok" as const, count: graded.length, recalled, percent: Math.round((recalled / graded.length) * 100) };
}

export function percentChange(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

export function dayOf(iso: string, tz: string) {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

function round1(n: number) {
  return Math.round(n * 10) / 10;
}
