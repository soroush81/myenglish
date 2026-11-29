import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { buildListeningPrompt, exerciseSchema, LISTENING_SYSTEM, sanitizeExercise, type Level } from "@/lib/listening/exercise";
import { AnalysisError, generateStructured } from "@/lib/server/analysis-llm";
import { checkAiTextLimit } from "@/lib/server/limits";
import { jsonError, requireUser } from "@/lib/server/request";
import { resolveVoiceProvider } from "@/lib/server-env";

export const runtime = "nodejs";
export const maxDuration = 120;

const bodySchema = z.object({ level: z.number().int().min(1).max(5) });

/**
 * Creates a new listening exercise: an original AI-written dialogue (stored as is_synthetic, with that attribution)
 * plus comprehension questions. Audio is synthesized in the browser; nothing is presented as an authentic recording.
 */
export async function POST(request: NextRequest) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, userId } = auth;
  const aiLimit = await checkAiTextLimit(supabase, userId);
  if (!aiLimit.ok) return jsonError(429, aiLimit.code, aiLimit.message, aiLimit.retryAfterSeconds ? { "Retry-After": String(aiLimit.retryAfterSeconds) } : undefined);
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "bad_request", "Choose a level from 1 to 5.");
  const level = parsed.data.level as Level;

  const [{ data: profile }, { data: recent }] = await Promise.all([
    supabase.from("profiles").select("conversation_preferences").eq("id", userId).maybeSingle(),
    supabase.from("listening_exercises").select("source_title").eq("user_id", userId).order("started_at", { ascending: false }).limit(15),
  ]);
  const provider = resolveVoiceProvider((profile?.conversation_preferences as Record<string, unknown> | null)?.voice_provider);
  if (!provider) return jsonError(503, "no_provider", "No AI provider is configured.");

  try {
    const r = await generateStructured(exerciseSchema, "listening_exercise", LISTENING_SYSTEM, buildListeningPrompt(level, (recent ?? []).map((x) => x.source_title)), provider);
    const ex = sanitizeExercise(r.data);
    const { data, error } = await supabase
      .from("listening_exercises")
      .insert({
        user_id: userId,
        source_id: `generated:${r.provider}:${r.model}`,
        source_title: ex.title.slice(0, 200),
        source_url: null,
        source_license: "Original script generated for this app; no third-party content",
        attribution: "AI-written dialogue, read by synthetic voices (Gemini TTS or the browser)",
        is_synthetic: true,
        level,
        transcript: ex.lines.map((l) => `${l.speaker}: ${l.text}`).join("\n"),
        questions: { scenario: ex.scenario, speakers: ex.speakers, lines: ex.lines, questions: ex.questions, vocabulary: ex.vocabulary } as never,
      })
      .select("id")
      .single();
    if (error || !data) return jsonError(500, "db_error", "Couldn't save the exercise.");
    await supabase.from("usage_logs").insert({ user_id: userId, provider: r.provider, operation: "listening.generate", model: r.model, units: r.usage });
    return NextResponse.json({ id: data.id, level, exercise: ex });
  } catch (err) {
    const e = err instanceof AnalysisError ? err : new AnalysisError("internal", "Couldn't create an exercise.", 500);
    return jsonError(e.status, e.code, e.message);
  }
}
