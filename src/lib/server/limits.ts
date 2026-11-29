import "server-only";

import type { ServerSupabase } from "@/lib/supabase/server";
import { getServerConfig } from "@/lib/server-env";

export type LimitResult =
  | { ok: true; maxSessionSeconds: number }
  | { ok: false; code: string; message: string; retryAfterSeconds?: number };

/**
 * Per-user voice limits computed from persisted data (works across serverless instances):
 * - burst: at most 4 session starts per 2 minutes (stops reconnect loops and abuse)
 * - daily session count and daily voice minutes (rolling 24 h)
 * - daily cost ceiling, when a price is configured
 */
export async function checkVoiceLimits(supabase: ServerSupabase, userId: string): Promise<LimitResult> {
  const cfg = getServerConfig();
  const dayStart = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const burstStart = new Date(Date.now() - 2 * 60 * 1000).toISOString();

  const [burst, today, minutes] = await Promise.all([
    supabase
      .from("usage_logs")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("operation", "live.session.create")
      .gte("created_at", burstStart),
    supabase
      .from("usage_logs")
      .select("estimated_cost_usd, operation")
      .eq("user_id", userId)
      .in("operation", ["live.session.create", "live.session.usage"])
      .eq("status", "ok")
      .gte("created_at", dayStart),
    supabase
      .from("learning_sessions")
      .select("active_seconds")
      .eq("user_id", userId)
      .gte("created_at", dayStart)
      .not("voice_provider", "is", null),
  ]);
  const dbError = burst.error ?? today.error ?? minutes.error;
  if (dbError) {
    console.error("[limits] query failed", { code: dbError.code, message: dbError.message });
    return {
      ok: false,
      code: "limits_unavailable",
      message:
        dbError.code === "42501" || /permission denied/i.test(dbError.message)
          ? "Database permissions are missing. Run supabase/migrations/20261129000003_grants.sql in the Supabase SQL editor."
          : dbError.code === "42P01" || dbError.code === "PGRST205"
            ? "A database table is missing. Run all files in supabase/migrations in order."
            : `Couldn't verify usage limits (database error ${dbError.code ?? "unknown"}).`,
    };
  }

  if ((burst.count ?? 0) >= 4) {
    return { ok: false, code: "rate_limited", message: "Too many connection attempts. Wait a minute and try again.", retryAfterSeconds: 60 };
  }
  const starts = (today.data ?? []).filter((r) => r.operation === "live.session.create").length;
  if (starts >= cfg.maxVoiceSessionsPerDay) {
    return { ok: false, code: "daily_sessions", message: `Daily limit of ${cfg.maxVoiceSessionsPerDay} voice sessions reached.` };
  }
  const usedSeconds = (minutes.data ?? []).reduce((s, r) => s + (r.active_seconds ?? 0), 0);
  const remaining = cfg.maxVoiceMinutesPerDay * 60 - usedSeconds;
  if (remaining <= 60) {
    return { ok: false, code: "daily_minutes", message: `Daily voice limit of ${cfg.maxVoiceMinutesPerDay} minutes reached.` };
  }
  const spent = (today.data ?? []).reduce((s, r) => s + Number(r.estimated_cost_usd ?? 0), 0);
  if (spent >= cfg.dailyCostLimitUsd) {
    return { ok: false, code: "daily_cost", message: `Daily cost limit ($${cfg.dailyCostLimitUsd}) reached.` };
  }
  return { ok: true, maxSessionSeconds: Math.min(remaining, cfg.maxVoiceSessionMinutes * 60) };
}

/**
 * Cost estimate only when the owner sets the current per-minute price (OPENAI_LIVE_USD_PER_MINUTE).
 * Prices change, so none is hardcoded. null means "unknown", never zero.
 */
export function estimateLiveCostUsd(seconds: number): number | null {
  const perMinute = Number.parseFloat(process.env.OPENAI_LIVE_USD_PER_MINUTE ?? "");
  if (!Number.isFinite(perMinute) || perMinute <= 0) return null;
  return Math.round((seconds / 60) * perMinute * 10000) / 10000;
}

const AI_TEXT_OPERATIONS = ["analysis.session", "vocabulary.suggest", "vocabulary.check", "listening.generate", "shadowing.transcribe", "tts.generate"];

/**
 * Per-user cap on AI text calls (analysis, suggestions, checks, listening, transcription), counted from usage_logs
 * so it holds across serverless instances. Defaults: 60/hour, 400/day (AI_TEXT_PER_HOUR, AI_TEXT_PER_DAY).
 */
export async function checkAiTextLimit(supabase: ServerSupabase, userId: string): Promise<LimitResult> {
  const perHour = Number.parseInt(process.env.AI_TEXT_PER_HOUR ?? "", 10) || 60;
  const perDay = Number.parseInt(process.env.AI_TEXT_PER_DAY ?? "", 10) || 400;
  const count = async (ms: number) =>
    supabase
      .from("usage_logs")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .in("operation", AI_TEXT_OPERATIONS)
      .gte("created_at", new Date(Date.now() - ms).toISOString());
  const [hour, day] = await Promise.all([count(3600_000), count(86_400_000)]);
  if (hour.error || day.error) return { ok: false, code: "limits_unavailable", message: "Couldn't verify usage limits. Please try again." };
  if ((day.count ?? 0) >= perDay) return { ok: false, code: "ai_daily_limit", message: `Daily limit of ${perDay} AI requests reached. It resets within 24 hours.` };
  if ((hour.count ?? 0) >= perHour)
    return { ok: false, code: "ai_rate_limited", message: "You're going fast! Too many AI requests this hour; try again in a few minutes.", retryAfterSeconds: 300 };
  return { ok: true, maxSessionSeconds: 0 };
}
