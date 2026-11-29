import type { Skill, SkillAssessment } from "@/lib/db/types";
import { addDays } from "./curriculum";

/** A day counts toward the streak after at least this much real active practice. */
export const STREAK_MIN_SECONDS = 15 * 60;

/** Minimum number of assessments before a skill score/trend is displayed. */
export const MIN_ASSESSMENTS_FOR_TREND = 3;

export type DayTotal = { date: string; totalSeconds: number };

export type StreakInfo = {
  current: number;
  todayCounts: boolean;
  week: { date: string; totalSeconds: number; counts: boolean }[];
};

export function computeStreak(days: DayTotal[], today: string, minSeconds = STREAK_MIN_SECONDS): StreakInfo {
  const byDate = new Map(days.map((d) => [d.date, d.totalSeconds]));
  const counts = (date: string) => (byDate.get(date) ?? 0) >= minSeconds;
  const todayCounts = counts(today);
  // Today isn't over: an unfinished today doesn't break the streak, it just isn't counted yet.
  let cursor = todayCounts ? today : addDays(today, -1);
  let current = 0;
  while (counts(cursor)) {
    current += 1;
    cursor = addDays(cursor, -1);
  }
  const week = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(today, i - 6);
    return { date, totalSeconds: byDate.get(date) ?? 0, counts: counts(date) };
  });
  return { current, todayCounts, week };
}

export type SkillProgress =
  | { status: "insufficient"; count: number; needed: number }
  | { status: "ok"; count: number; latest: number; average: number; delta: number | null; confidence: SkillAssessment["confidence"] };

/**
 * Summarize one skill from real assessments only.
 * latest = most recent score; average = mean of the last 5; delta = mean(last 3) − mean(previous 3), when 6+ exist.
 */
export function skillProgress(assessments: Pick<SkillAssessment, "skill" | "score" | "assessed_at" | "confidence">[], skill: Skill): SkillProgress {
  const list = assessments
    .filter((a) => a.skill === skill)
    .sort((a, b) => b.assessed_at.localeCompare(a.assessed_at));
  if (list.length < MIN_ASSESSMENTS_FOR_TREND) {
    return { status: "insufficient", count: list.length, needed: MIN_ASSESSMENTS_FOR_TREND };
  }
  const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
  const scores = list.map((a) => Number(a.score));
  const delta = scores.length >= 6 ? round1(mean(scores.slice(0, 3)) - mean(scores.slice(3, 6))) : null;
  return {
    status: "ok",
    count: list.length,
    latest: round1(scores[0]),
    average: round1(mean(scores.slice(0, 5))),
    delta,
    confidence: list[0].confidence,
  };
}

function round1(n: number) {
  return Math.round(n * 10) / 10;
}
