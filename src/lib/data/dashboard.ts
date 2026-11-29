import "server-only";

import { addDays, blockProgress, localDate } from "@/lib/learning/curriculum";
import { computeStreak, skillProgress } from "@/lib/learning/stats";
import type { DailyProgress, Mistake, SkillAssessment } from "@/lib/db/types";
import { getViewer } from "./auth";

export async function getDashboardData() {
  const { supabase, userId, profile } = await getViewer();
  const timezone = profile?.timezone ?? "UTC";
  const today = localDate(timezone);
  const since = addDays(today, -30);
  const nowIso = new Date().toISOString();
  const weekAheadIso = new Date(Date.now() + 7 * 86_400_000).toISOString();

  const [progressRes, assessmentsRes, mistakesRes, vocabCountRes, vocabWeekRes, dueNowRes, dueWeekRes, activeSessionRes] =
    await Promise.all([
      supabase.from("daily_progress").select("*").eq("user_id", userId).gte("progress_date", since).order("progress_date"),
      supabase
        .from("skill_assessments")
        .select("skill, score, assessed_at, confidence")
        .eq("user_id", userId)
        .in("skill", ["speaking_fluency", "listening_comprehension"])
        .order("assessed_at", { ascending: false })
        .limit(40),
      supabase
        .from("mistakes")
        .select("id, original_text, corrected_text, severity, category, occurrences, last_seen_at")
        .eq("user_id", userId)
        .is("resolved_at", null)
        .in("severity", ["error", "unnatural"])
        .order("last_seen_at", { ascending: false })
        .limit(4),
      supabase.from("vocabulary").select("id", { count: "exact", head: true }).eq("user_id", userId),
      supabase
        .from("vocabulary")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .gte("learned_at", new Date(Date.now() - 7 * 86_400_000).toISOString()),
      supabase.from("review_schedule").select("id", { count: "exact", head: true }).eq("user_id", userId).lte("due_at", nowIso),
      supabase
        .from("review_schedule")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .gt("due_at", nowIso)
        .lte("due_at", weekAheadIso),
      supabase
        .from("learning_sessions")
        .select("id, status")
        .eq("user_id", userId)
        .eq("session_date", today)
        .eq("kind", "daily")
        .in("status", ["active", "paused"])
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

  const firstError = [progressRes, assessmentsRes, mistakesRes, vocabCountRes, vocabWeekRes, dueNowRes, dueWeekRes, activeSessionRes].find(
    (r) => r.error,
  )?.error;

  const progressRows = (progressRes.data ?? []) as DailyProgress[];
  const todayRow = progressRows.find((r) => r.progress_date === today);
  const blocks = blockProgress({
    speaking: todayRow?.speaking_seconds,
    listening: todayRow?.listening_seconds,
    shadowing: todayRow?.shadowing_seconds,
    expressions: todayRow?.expressions_seconds,
    recall: todayRow?.recall_seconds,
  });
  const goalSeconds = (profile?.daily_goal_minutes ?? 60) * 60;
  const assessments = (assessmentsRes.data ?? []) as Pick<SkillAssessment, "skill" | "score" | "assessed_at" | "confidence">[];

  return {
    loadError: firstError
      ? firstError.code === "42501" || /permission denied/i.test(firstError.message)
        ? "Database permissions are missing. Run supabase/migrations/20261129000003_grants.sql in Supabase."
        : `Some of your data couldn't be loaded (database error ${firstError.code ?? "unknown"}). Check that all migrations ran.`
      : null,
    displayName: profile?.display_name ?? null,
    persianSupport: profile?.persian_support_level ?? 2,
    today,
    blocks,
    todaySeconds: todayRow?.total_seconds ?? 0,
    goalSeconds,
    resumableSessionId: activeSessionRes.data?.id ?? null,
    streak: computeStreak(
      progressRows.map((r) => ({ date: r.progress_date, totalSeconds: r.total_seconds })),
      today,
    ),
    speaking: skillProgress(assessments, "speaking_fluency"),
    listening: skillProgress(assessments, "listening_comprehension"),
    recentMistakes: (mistakesRes.data ?? []) as Pick<
      Mistake,
      "id" | "original_text" | "corrected_text" | "severity" | "category" | "occurrences" | "last_seen_at"
    >[],
    vocabulary: { total: vocabCountRes.count ?? 0, thisWeek: vocabWeekRes.count ?? 0 },
    reviews: { dueNow: dueNowRes.count ?? 0, dueThisWeek: dueWeekRes.count ?? 0 },
  };
}

export type DashboardData = Awaited<ReturnType<typeof getDashboardData>>;
