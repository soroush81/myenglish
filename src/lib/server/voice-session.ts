import "server-only";

import { localDate } from "@/lib/learning/curriculum";
import { checkVoiceLimits } from "@/lib/server/limits";
import { jsonError } from "@/lib/server/request";
import type { ServerSupabase } from "@/lib/supabase/server";
import { buildAlexInstructions } from "@/lib/voice/alex";
import { loadCoachMemory } from "@/lib/voice/memory";
import { pickTopic, topicById, type Topic } from "@/lib/voice/topics";

export type PreparedVoiceSession = {
  learningSessionId: string;
  topic: Topic;
  instructions: string;
  maxSessionSeconds: number;
  isReconnect: boolean;
  /** Mark a just-created session abandoned if the provider call fails. */
  abandonIfNew: () => Promise<void>;
};

/**
 * Provider-independent part of starting (or resuming) a voice conversation:
 * usage limits, learner profile + long-term memory, the learning_sessions row, and Alex's instructions.
 */
export async function prepareVoiceSession(
  supabase: ServerSupabase,
  userId: string,
  opts: { learningSessionId?: string; provider: string; model: string },
): Promise<PreparedVoiceSession | { error: Response }> {
  const limits = await checkVoiceLimits(supabase, userId);
  if (!limits.ok) {
    return {
      error: jsonError(429, limits.code, limits.message, limits.retryAfterSeconds ? { "Retry-After": String(limits.retryAfterSeconds) } : undefined),
    };
  }

  const [{ data: profile }, memory] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
    loadCoachMemory(supabase, userId),
  ]);

  let session: { id: string; topic: string | null; active_seconds: number };
  if (opts.learningSessionId) {
    const { data } = await supabase
      .from("learning_sessions")
      .select("id, topic, active_seconds, status")
      .eq("id", opts.learningSessionId)
      .eq("user_id", userId)
      .maybeSingle();
    if (!data || !["active", "paused"].includes(data.status)) {
      return { error: jsonError(409, "session_not_active", "That conversation has already ended. Start a new one.") };
    }
    session = data;
  } else {
    const topic = pickTopic(memory.recentTopicIds);
    const { data, error } = await supabase
      .from("learning_sessions")
      .insert({
        user_id: userId,
        session_date: localDate(profile?.timezone ?? "UTC"),
        kind: "speaking",
        status: "active",
        topic: topic.id,
        started_at: new Date().toISOString(),
        voice_provider: opts.provider,
        voice_model: opts.model,
      })
      .select("id, topic, active_seconds")
      .single();
    if (error || !data) {
      return { error: jsonError(500, "db_error", "Couldn't create the session. Check that all database migrations ran.") };
    }
    session = data;
  }

  const topic = topicById(session.topic) ?? pickTopic([]);
  const maxSessionSeconds = Math.max(60, limits.maxSessionSeconds - session.active_seconds);
  const instructions = buildAlexInstructions({
    displayName: profile?.display_name ?? null,
    level: profile?.current_level ?? "B2",
    targetLevel: profile?.target_level ?? "C1",
    persianSupportLevel: profile?.persian_support_level ?? 2,
    topic,
    memory: memory.facts,
    maxMinutes: Math.round(maxSessionSeconds / 60),
  });

  const isReconnect = Boolean(opts.learningSessionId);
  return {
    learningSessionId: session.id,
    topic,
    instructions,
    maxSessionSeconds,
    isReconnect,
    abandonIfNew: async () => {
      if (isReconnect) return;
      await supabase.from("learning_sessions").update({ status: "abandoned", ended_at: new Date().toISOString() }).eq("id", session.id);
    },
  };
}

export async function logVoiceUsage(
  supabase: ServerSupabase,
  row: { userId: string; provider: string; model: string; sessionId: string; reconnect: boolean; status?: "ok" | "error"; errorCode?: string },
) {
  await supabase.from("usage_logs").insert({
    user_id: row.userId,
    provider: row.provider,
    operation: "live.session.create",
    model: row.model,
    session_id: row.sessionId,
    units: { reconnect: row.reconnect },
    status: row.status ?? "ok",
    error_code: row.errorCode ?? null,
  });
}
