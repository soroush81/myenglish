import "server-only";

import { addDays, localDate } from "@/lib/learning/curriculum";
import { consistency, percentChange, pronunciationTrack, rangeDates, RANGE_DAYS, retention, skillTrack, studySeries, totalMinutes, type Range } from "@/lib/learning/progress";
import { getViewer } from "./auth";

export const SKILL_TRACKS = [
  { key: "speaking_fluency", label: "Speaking fluency", source: "AI estimate from conversations" },
  { key: "listening_comprehension", label: "Listening comprehension", source: "Listening Lab quiz scores" },
  { key: "pronunciation", label: "Pronunciation (intelligibility)", source: "% words understood in Shadowing" },
  { key: "vocabulary_activation", label: "Vocabulary activation", source: "AI estimate from conversations" },
  { key: "grammar_accuracy", label: "Grammar accuracy", source: "AI estimate from conversations" },
  { key: "naturalness", label: "Naturalness", source: "AI estimate from conversations" },
  { key: "response_speed", label: "Response speed", source: "Measured reply latency (approximate)" },
] as const;

export async function getProgressData(range: Range) {
  const { supabase, userId, profile } = await getViewer();
  const tz = profile?.timezone ?? "UTC";
  const today = localDate(tz);
  const dates = rangeDates(range, today);
  const prevStart = addDays(dates[0], -RANGE_DAYS[range]);
  const sinceIso = new Date(Date.now() - (RANGE_DAYS[range] + 1) * 86_400_000).toISOString();
  const trendSince = new Date(Date.now() - 90 * 86_400_000).toISOString();

  const [progress, assessments, attempts, mistakesNew, recurring, reviews, vocab, listening] = await Promise.all([
    supabase.from("daily_progress").select("*").eq("user_id", userId).gte("progress_date", prevStart).order("progress_date"),
    supabase.from("skill_assessments").select("skill, score, assessed_at").eq("user_id", userId).gte("assessed_at", trendSince).order("assessed_at"),
    supabase.from("pronunciation_attempts").select("match_ratio, created_at").eq("user_id", userId).gte("created_at", trendSince),
    supabase.from("mistakes").select("category, severity").eq("user_id", userId).gte("first_seen_at", sinceIso),
    supabase.from("mistakes").select("id, original_text, corrected_text, occurrences, resolved_at").eq("user_id", userId).gte("occurrences", 2).order("occurrences", { ascending: false }).limit(6),
    supabase.from("review_schedule").select("last_grade").eq("user_id", userId).gte("last_reviewed_at", sinceIso),
    supabase.from("vocabulary").select("mastery_status, learned_at, active_use_count").eq("user_id", userId),
    supabase.from("listening_exercises").select("level, score, completed_at").eq("user_id", userId).not("completed_at", "is", null).gte("completed_at", sinceIso),
  ]);

  const rows = progress.data ?? [];
  const series = studySeries(rows, dates);
  const prevSeries = studySeries(rows, rangeDates(range, addDays(dates[0], -1)));
  const minutes = totalMinutes(series);

  const tracks = SKILL_TRACKS.map((t) => ({
    ...t,
    track: t.key === "pronunciation" ? pronunciationTrack(attempts.data ?? [], tz) : skillTrack(assessments.data ?? [], t.key, tz),
  }));

  const categories = (mistakesNew.data ?? []).reduce<Record<string, number>>((acc, m) => ({ ...acc, [m.category]: (acc[m.category] ?? 0) + 1 }), {});
  const v = vocab.data ?? [];
  const startIso = new Date(`${dates[0]}T00:00:00Z`).toISOString();
  const listen = listening.data ?? [];

  return {
    range,
    dates,
    series,
    minutes,
    minutesChange: percentChange(minutes, totalMinutes(prevSeries)),
    consistency: consistency(rows, dates),
    tracks,
    mistakes: { newInPeriod: mistakesNew.data?.length ?? 0, byCategory: categories, recurring: recurring.data ?? [] },
    vocabulary: {
      total: v.length,
      newInPeriod: v.filter((x) => x.learned_at >= startIso).length,
      activelyUsed: v.filter((x) => x.active_use_count > 0).length,
      mastery: (["new", "learning", "reviewing", "mastered"] as const).map((m) => ({ status: m, count: v.filter((x) => x.mastery_status === m).length })),
      retention: retention(reviews.data ?? []),
    },
    listening: listen.length
      ? {
          exercises: listen.length,
          avg: Math.round(listen.reduce((s, l) => s + Number(l.score ?? 0), 0) / listen.length),
          byLevel: [1, 2, 3, 4, 5]
            .map((lv) => {
              const xs = listen.filter((l) => l.level === lv);
              return { level: lv, count: xs.length, avg: xs.length ? Math.round(xs.reduce((s, l) => s + Number(l.score ?? 0), 0) / xs.length) : null };
            })
            .filter((x) => x.count > 0),
        }
      : null,
  };
}

export type ProgressData = Awaited<ReturnType<typeof getProgressData>>;
