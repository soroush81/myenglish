import { NextResponse } from "next/server";
import { z } from "zod";
import { expressionSchema } from "@/lib/analysis/schema";
import { AnalysisError, generateStructured } from "@/lib/server/analysis-llm";
import { checkAiTextLimit } from "@/lib/server/limits";
import { jsonError, requireUser } from "@/lib/server/request";
import { resolveVoiceProvider } from "@/lib/server-env";

export const runtime = "nodejs";
export const maxDuration = 60;

const suggestionSchema = z.object({ expressions: z.array(expressionSchema.omit({ used_by_learner: true })).min(1).max(6) });

const SYSTEM = `You are an American English coach choosing high-value expressions for an advanced learner (native Persian, B2 → C1/C2).
Pick natural, current, everyday American expressions: collocations, phrasal verbs, idioms, conversational reactions and sentence patterns that educated Americans actually use in conversation. No outdated or rare idioms, no textbook clichés ("raining cats and dogs"), nothing below B2, no slurs or vulgarity. Mix kinds. Examples must sound like real speech.`;

/** Suggest 5 new expressions tailored to the learner's weak areas and recent topics (not saved until chosen). */
export async function POST() {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, userId } = auth;
  const aiLimit = await checkAiTextLimit(supabase, userId);
  if (!aiLimit.ok) return jsonError(429, aiLimit.code, aiLimit.message, aiLimit.retryAfterSeconds ? { "Retry-After": String(aiLimit.retryAfterSeconds) } : undefined);

  const [{ data: profile }, { data: memory }, { data: vocab }] = await Promise.all([
    supabase.from("profiles").select("persian_support_level, conversation_preferences").eq("id", userId).maybeSingle(),
    supabase.from("learning_memory").select("memory_type, content").eq("user_id", userId).order("weight", { ascending: false }).limit(12),
    supabase.from("vocabulary").select("expression").eq("user_id", userId).order("learned_at", { ascending: false }).limit(300),
  ]);
  const provider = resolveVoiceProvider((profile?.conversation_preferences as Record<string, unknown> | null)?.voice_provider);
  if (!provider) return jsonError(503, "no_provider", "No AI provider is configured.");

  const persian = (profile?.persian_support_level ?? 2) > 0;
  const prompt = [
    "Suggest exactly 5 expressions.",
    persian ? "Include a short Persian meaning (meaning_fa)." : "Set meaning_fa to null.",
    memory?.length ? `What we know about the learner:\n${memory.map((m) => `- ${m.memory_type}: ${m.content}`).join("\n")}` : "No learner history yet; choose broadly useful conversational expressions.",
    vocab?.length ? `Already in their library (do NOT repeat): ${vocab.map((v) => v.expression).join("; ")}` : "",
  ].join("\n\n");

  try {
    const r = await generateStructured(suggestionSchema, "expression_suggestions", SYSTEM, prompt, provider);
    const known = new Set((vocab ?? []).map((v) => v.expression.toLowerCase().trim()));
    const fresh = r.data.expressions.filter((e) => !known.has(e.expression.toLowerCase().trim())).slice(0, 5);
    await supabase.from("usage_logs").insert({ user_id: userId, provider: r.provider, operation: "vocabulary.suggest", model: r.model, units: r.usage });
    return NextResponse.json({ expressions: fresh });
  } catch (err) {
    const e = err instanceof AnalysisError ? err : new AnalysisError("internal", "Couldn't get suggestions.", 500);
    return jsonError(e.status, e.code, e.message);
  }
}
