import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { AnalysisError, generateStructured } from "@/lib/server/analysis-llm";
import { checkAiTextLimit } from "@/lib/server/limits";
import { jsonError, requireUser } from "@/lib/server/request";
import { resolveVoiceProvider } from "@/lib/server-env";

export const runtime = "nodejs";
export const maxDuration = 30;

const bodySchema = z.object({ vocabularyId: z.uuid(), sentence: z.string().trim().min(3).max(500) });

const verdictSchema = z.object({
  uses_expression: z.boolean().describe("The sentence actually contains the target expression (inflections allowed)"),
  correct: z.boolean().describe("Grammatically correct and the expression is used with the right meaning"),
  natural: z.boolean().describe("An educated American would plausibly say it this way"),
  feedback: z.string().describe("One or two sentences of specific, encouraging, honest feedback"),
  improved: z.string().nullable().describe("A more natural version of the learner's sentence, or null if already natural"),
});

const SYSTEM = `You check whether an advanced English learner used a target expression correctly and naturally in their own sentence (General American English). Be fair: don't penalize valid variations, informal style, or other dialects. Judge meaning, grammar and naturalness. Keep feedback short.`;

/** Active-use practice: the learner writes their own sentence; correct use is real evidence of active vocabulary. */
export async function POST(request: NextRequest) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, userId } = auth;
  const aiLimit = await checkAiTextLimit(supabase, userId);
  if (!aiLimit.ok) return jsonError(429, aiLimit.code, aiLimit.message, aiLimit.retryAfterSeconds ? { "Retry-After": String(aiLimit.retryAfterSeconds) } : undefined);
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "bad_request", "Write a sentence first.");

  const [{ data: item }, { data: profile }] = await Promise.all([
    supabase.from("vocabulary").select("id, expression, meaning, active_use_count, failed_use_count").eq("id", parsed.data.vocabularyId).eq("user_id", userId).maybeSingle(),
    supabase.from("profiles").select("conversation_preferences").eq("id", userId).maybeSingle(),
  ]);
  if (!item) return jsonError(404, "not_found", "Expression not found.");
  const provider = resolveVoiceProvider((profile?.conversation_preferences as Record<string, unknown> | null)?.voice_provider);
  if (!provider) return jsonError(503, "no_provider", "No AI provider is configured.");

  try {
    const r = await generateStructured(
      verdictSchema,
      "usage_check",
      SYSTEM,
      `Target expression: "${item.expression}" (meaning: ${item.meaning})\nLearner's sentence: "${parsed.data.sentence}"`,
      provider,
    );
    const success = r.data.uses_expression && r.data.correct;
    await Promise.all([
      supabase
        .from("vocabulary")
        .update(
          success
            ? { active_use_count: item.active_use_count + 1, last_used_at: new Date().toISOString() }
            : { failed_use_count: item.failed_use_count + 1 },
        )
        .eq("id", item.id),
      supabase.from("usage_logs").insert({ user_id: userId, provider: r.provider, operation: "vocabulary.check", model: r.model, units: r.usage }),
    ]);
    return NextResponse.json({ ...r.data, counted: success });
  } catch (err) {
    const e = err instanceof AnalysisError ? err : new AnalysisError("internal", "Couldn't check the sentence.", 500);
    return jsonError(e.status, e.code, e.message);
  }
}
