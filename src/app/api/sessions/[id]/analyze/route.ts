import { NextResponse, type NextRequest } from "next/server";
import { hasEnoughSpeech, transcriptMetrics } from "@/lib/analysis/metrics";
import { planPersistence } from "@/lib/analysis/plan";
import { buildAnalysisPrompt } from "@/lib/analysis/prompt";
import type { AnalyzeResponse, FeedbackReport } from "@/lib/analysis/report";
import { AnalysisError, analyzeTranscript } from "@/lib/server/analysis-llm";
import { checkAiTextLimit } from "@/lib/server/limits";
import { jsonError, requireUser, UUID_RE } from "@/lib/server/request";
import type { ServerSupabase } from "@/lib/supabase/server";
import { resolveVoiceProvider } from "@/lib/server-env";
import { topicById } from "@/lib/voice/topics";

export const runtime = "nodejs";
export const maxDuration = 120;

/**
 * Post-session analysis pipeline (separate from the live conversation):
 * transcript → measured metrics → structured AI analysis → feedback report + mistakes, vocabulary,
 * spaced-repetition items, skill assessments and long-term memory. Idempotent per session.
 */
export async function POST(_request: NextRequest, ctx: RouteContext<"/api/sessions/[id]/analyze">) {
  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) return jsonError(400, "bad_request", "Invalid session id.");
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, userId } = auth;

  const { data: session } = await supabase
    .from("learning_sessions")
    .select("id, status, topic")
    .eq("id", id)
    .eq("user_id", userId)
    .maybeSingle();
  if (!session) return jsonError(404, "not_found", "Session not found.");

  const existing = await loadFeedback(supabase, id);
  if (existing) return NextResponse.json(existing);
  const aiLimit = await checkAiTextLimit(supabase, userId);
  if (!aiLimit.ok) return jsonError(429, aiLimit.code, aiLimit.message, aiLimit.retryAfterSeconds ? { "Retry-After": String(aiLimit.retryAfterSeconds) } : undefined);
  if (session.status !== "completed") return jsonError(409, "not_completed", "This conversation isn't finished yet.");

  const { data: turns, error: turnsError } = await supabase
    .from("conversation_turns")
    .select("speaker, text, response_latency_ms")
    .eq("session_id", id)
    .order("turn_index");
  if (turnsError) return jsonError(500, "db_error", "Couldn't load the transcript.");

  const metrics = transcriptMetrics(turns ?? []);
  if (!hasEnoughSpeech(metrics)) {
    const body: AnalyzeResponse = {
      status: "insufficient",
      metrics,
      message: "Not enough of your speech to analyze reliably (needs at least 3 turns and 40 words). Talk a bit longer next time.",
    };
    return NextResponse.json(body);
  }

  const [{ data: profile }, { data: mistakes }, { data: vocabulary }, { data: memory }] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
    supabase
      .from("mistakes")
      .select("id, pattern_key, occurrences, original_text, corrected_text")
      .eq("user_id", userId)
      .is("resolved_at", null)
      .order("occurrences", { ascending: false })
      .limit(500),
    supabase.from("vocabulary").select("id, expression, active_use_count").eq("user_id", userId).limit(5000),
    supabase.from("learning_memory").select("id, memory_type, key, weight").eq("user_id", userId).limit(500),
  ]);

  const prefs = (profile?.conversation_preferences ?? {}) as Record<string, unknown>;
  const provider = resolveVoiceProvider(prefs.voice_provider);
  if (!provider) return jsonError(503, "no_provider", "No AI provider is configured for analysis.");

  const topic = topicById(session.topic);
  const prompt = buildAnalysisPrompt({
    level: profile?.current_level ?? "B2",
    targetLevel: profile?.target_level ?? "C1",
    persianSupportLevel: profile?.persian_support_level ?? 2,
    topicCategory: topic?.category ?? null,
    knownRecurringMistakes: (mistakes ?? []).slice(0, 15).map((m) => `${m.pattern_key}: "${m.original_text}" → "${m.corrected_text}"`),
    metrics,
    turns: (turns ?? []).map((t) => ({ speaker: t.speaker, text: t.text })),
  });

  let result;
  try {
    result = await analyzeTranscript(prompt, provider);
  } catch (err) {
    const e = err instanceof AnalysisError ? err : new AnalysisError("internal", "Analysis failed.", 500);
    await supabase.from("usage_logs").insert({ user_id: userId, provider, operation: "analysis.session", session_id: id, status: "error", error_code: e.code });
    return jsonError(e.status, e.code, e.message);
  }

  const { analysis } = result;
  const report: FeedbackReport = { schema_version: 1, analysis, metrics, provider: result.provider, model: result.model };
  const scores = Object.fromEntries(Object.entries(analysis.scores).map(([k, v]) => [k, v.score]));

  // Feedback first: it makes the pipeline idempotent (a retry returns this instead of re-counting mistakes).
  const { error: fbError } = await supabase
    .from("session_feedback")
    .insert({ session_id: id, user_id: userId, summary: analysis.summary, scores, report, model: `${result.provider}:${result.model}` });
  if (fbError) {
    if (fbError.code === "23505") {
      const again = await loadFeedback(supabase, id);
      if (again) return NextResponse.json(again);
    }
    return jsonError(500, "db_error", "Couldn't save the feedback.");
  }

  const plan = planPersistence(analysis, metrics, {
    mistakes: mistakes ?? [],
    vocabulary: vocabulary ?? [],
    memory: memory ?? [],
  });
  const warnings = await applyPlan(supabase, userId, id, session.topic, plan);

  await supabase.from("usage_logs").insert({
    user_id: userId,
    provider: result.provider,
    operation: "analysis.session",
    model: result.model,
    session_id: id,
    units: { input_tokens: result.usage.inputTokens, output_tokens: result.usage.outputTokens, warnings },
  });

  const body: AnalyzeResponse = { status: "ready", report, createdAt: new Date().toISOString() };
  return NextResponse.json(body);
}

async function loadFeedback(supabase: ServerSupabase, sessionId: string): Promise<AnalyzeResponse | null> {
  const { data } = await supabase.from("session_feedback").select("report, created_at").eq("session_id", sessionId).maybeSingle();
  if (!data) return null;
  return { status: "ready", report: data.report as unknown as FeedbackReport, createdAt: data.created_at };
}

/** Execute the plan. Each step is independent; failures are collected rather than aborting the rest. */
async function applyPlan(
  supabase: ServerSupabase,
  userId: string,
  sessionId: string,
  topicId: string | null,
  plan: ReturnType<typeof planPersistence>,
): Promise<string[]> {
  const warnings: string[] = [];
  const now = new Date();
  const tomorrow = new Date(now.getTime() + 86_400_000).toISOString();

  if (plan.mistakeInserts.length) {
    const { data, error } = await supabase
      .from("mistakes")
      .insert(
        plan.mistakeInserts.map((m) => ({
          user_id: userId,
          session_id: sessionId,
          category: m.category,
          severity: m.severity,
          original_text: m.original_text,
          corrected_text: m.corrected_text,
          natural_alternative: m.natural_alternative,
          explanation: m.explanation,
          explanation_fa: m.explanation_fa,
          practice_exercise: m.practice_exercise,
          pattern_key: m.pattern_key,
        })),
      )
      .select("id, pattern_key");
    if (error) warnings.push("mistakes");
    const toReview = (data ?? []).filter((row) => plan.mistakeInserts.find((m) => m.pattern_key === row.pattern_key)?.schedule);
    if (toReview.length) {
      const r = await supabase.from("review_schedule").insert(toReview.map((m) => ({ user_id: userId, mistake_id: m.id, due_at: tomorrow })));
      if (r.error) warnings.push("mistake_reviews");
    }
  }
  for (const u of plan.mistakeUpdates) {
    const r = await supabase
      .from("mistakes")
      .update({ occurrences: u.occurrences, last_seen_at: now.toISOString(), session_id: sessionId })
      .eq("id", u.id);
    if (r.error) warnings.push("mistake_update");
  }

  if (plan.vocabularyInserts.length) {
    const context = topicById(topicId)?.category ?? null;
    const { data, error } = await supabase
      .from("vocabulary")
      .insert(
        plan.vocabularyInserts.map((v) => ({
          ...v,
          user_id: userId,
          source: "conversation",
          source_session_id: sessionId,
          context,
          last_used_at: v.active_use_count > 0 ? now.toISOString() : null,
        })),
      )
      .select("id");
    if (error) warnings.push("vocabulary");
    if (data?.length) {
      const r = await supabase.from("review_schedule").insert(data.map((v) => ({ user_id: userId, vocabulary_id: v.id, due_at: tomorrow })));
      if (r.error) warnings.push("vocabulary_reviews");
    }
  }
  for (const v of plan.vocabularyActiveUse) {
    const r = await supabase.from("vocabulary").update({ active_use_count: v.active_use_count, last_used_at: now.toISOString() }).eq("id", v.id);
    if (r.error) warnings.push("vocabulary_use");
  }

  if (plan.assessments.length) {
    const r = await supabase.from("skill_assessments").insert(
      plan.assessments.map((a) => ({ ...a, user_id: userId, session_id: sessionId, evidence: a.evidence as never })),
    );
    if (r.error) warnings.push("assessments");
  }

  const memory = [...plan.memoryUpserts];
  if (topicId) memory.push({ existingId: null, memory_type: "recent_topic", key: topicId, content: `Talked about: ${topicById(topicId)?.opener ?? topicId}`, weight: 1 });
  for (const m of memory) {
    const row = { memory_type: m.memory_type, key: m.key, content: m.content, weight: m.weight, source_session_id: sessionId };
    const r = m.existingId
      ? await supabase.from("learning_memory").update(row as never).eq("id", m.existingId)
      : await supabase
          .from("learning_memory")
          .upsert({ ...row, user_id: userId } as never, { onConflict: "user_id,memory_type,key" });
    if (r.error) warnings.push("memory");
  }
  return warnings;
}
