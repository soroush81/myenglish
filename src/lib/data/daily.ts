import "server-only";

import type { FeedbackReport } from "@/lib/analysis/report";
import { blockProgress, localDate } from "@/lib/learning/curriculum";
import type { DailyProgress } from "@/lib/db/types";
import { getViewer } from "./auth";

/**
 * Today's 60-minute session state and the end-of-day report, assembled only from stored records
 * (daily_progress, session_feedback, mistakes, vocabulary, review_schedule). No AI, nothing invented.
 */
export async function getDailyData() {
  const { supabase, userId, profile } = await getViewer();
  const tz = profile?.timezone ?? "UTC";
  const today = localDate(tz);
  // Rows from the last ~36 h, filtered to the learner's calendar day below.
  const since = new Date(Date.now() - 36 * 3600_000).toISOString();
  const nowIso = new Date().toISOString();

  const [progressRes, feedbackRes, mistakesRes, vocabRes, dueRes, listeningRes] = await Promise.all([
    supabase.from("daily_progress").select("*").eq("user_id", userId).eq("progress_date", today).maybeSingle(),
    supabase.from("session_feedback").select("report, created_at").eq("user_id", userId).gte("created_at", since).order("created_at", { ascending: false }).limit(10),
    supabase
      .from("mistakes")
      .select("id, original_text, corrected_text, natural_alternative, severity, occurrences, last_seen_at")
      .eq("user_id", userId)
      .in("severity", ["error", "unnatural"])
      .gte("last_seen_at", since)
      .order("occurrences", { ascending: false })
      .limit(20),
    supabase.from("vocabulary").select("id, expression, meaning, example, learned_at").eq("user_id", userId).gte("learned_at", since).order("learned_at", { ascending: false }).limit(20),
    supabase.from("review_schedule").select("id", { count: "exact", head: true }).eq("user_id", userId).lte("due_at", nowIso),
    supabase.from("listening_exercises").select("score, completed_at").eq("user_id", userId).gte("started_at", since).not("completed_at", "is", null),
  ]);

  const onToday = (iso: string) => localDate(tz, new Date(iso)) === today;
  const p = progressRes.data as DailyProgress | null;
  const blocks = blockProgress({
    speaking: p?.speaking_seconds,
    listening: p?.listening_seconds,
    shadowing: p?.shadowing_seconds,
    expressions: p?.expressions_seconds,
    recall: p?.recall_seconds,
  });
  const reports = (feedbackRes.data ?? []).filter((f) => onToday(f.created_at)).map((f) => f.report as unknown as FeedbackReport);
  const latest = reports[0] ?? null;
  const listening = (listeningRes.data ?? []).filter((l) => l.completed_at && onToday(l.completed_at));

  return {
    today,
    blocks,
    totalSeconds: p?.total_seconds ?? 0,
    goalSeconds: (profile?.daily_goal_minutes ?? 60) * 60,
    report: {
      practiced: blocks.filter((b) => b.doneSeconds > 0).map((b) => ({ label: b.label, seconds: b.doneSeconds, planned: b.plannedSeconds })),
      mistakes: (mistakesRes.data ?? []).filter((m) => onToday(m.last_seen_at)).slice(0, 5),
      expressions: (vocabRes.data ?? []).filter((v) => onToday(v.learned_at)).slice(0, 5),
      speaking: latest
        ? {
            conversations: reports.length,
            scores: Object.fromEntries(Object.entries(latest.analysis.scores).map(([k, v]) => [k, Math.round(v.score)])),
            strengths: latest.analysis.strengths,
          }
        : null,
      listening: listening.length
        ? { exercises: listening.length, avgScore: Math.round(listening.reduce((s, l) => s + Number(l.score ?? 0), 0) / listening.length) }
        : null,
      weakAreas: [...new Set(reports.flatMap((r) => r.analysis.weak_areas))].slice(0, 5),
      dueReviews: dueRes.count ?? 0,
      tomorrowTopic: latest?.analysis.tomorrow_topic ?? null,
    },
  };
}

export type DailyData = Awaited<ReturnType<typeof getDailyData>>;
