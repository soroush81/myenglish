import type { NextRequest } from "next/server";
import { LEVELS, type ListeningExercise } from "@/lib/listening/exercise";
import { AnalysisError } from "@/lib/server/analysis-llm";
import { getGemini } from "@/lib/server/gemini";
import { synthesize } from "@/lib/server/gemini-tts";
import { checkAiTextLimit } from "@/lib/server/limits";
import { jsonError, requireUser, UUID_RE } from "@/lib/server/request";

export const runtime = "nodejs";
export const maxDuration = 120;

const STYLE: Record<number, string> = {
  1: "Read this conversation between two friends clearly, at a relaxed pace, with natural General American accents:",
  2: "Read this conversation between two people at a natural conversational pace, with General American accents:",
  3: "Perform this conversation between two close friends fast and casually, like real Americans chatting: natural connected speech, reductions and quick reactions:",
  5: "Perform this as a lively, natural American podcast-style conversation: expressive, with humor and natural pacing:",
};

/** Natural two-voice audio for a listening exercise (Gemini TTS). Three-speaker dialogues aren't supported by the model. */
export async function POST(_request: NextRequest, ctx: RouteContext<"/api/tts/listening/[id]">) {
  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) return jsonError(400, "bad_request", "Invalid exercise id.");
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, userId } = auth;
  const ai = getGemini();
  if (!ai) return jsonError(503, "gemini_not_configured", "AI voices need GEMINI_API_KEY.");

  const { data: row } = await supabase.from("listening_exercises").select("level, questions").eq("id", id).eq("user_id", userId).maybeSingle();
  if (!row) return jsonError(404, "not_found", "Exercise not found.");
  const ex = row.questions as unknown as Pick<ListeningExercise, "speakers" | "lines">;
  if (ex.speakers.length !== 2) {
    return jsonError(422, "three_speakers", "AI voices support two speakers; this exercise uses your browser's voices.");
  }

  const limit = await checkAiTextLimit(supabase, userId);
  if (!limit.ok) return jsonError(429, limit.code, limit.message);

  try {
    const { wav, model } = await synthesize(ai, {
      kind: "dialogue",
      speakers: [ex.speakers[0].name, ex.speakers[1].name],
      lines: ex.lines,
      style: STYLE[row.level] ?? STYLE[2],
    });
    await supabase.from("usage_logs").insert({ user_id: userId, provider: "google", operation: "tts.generate", model, units: { kind: "listening", bytes: wav.length, level: row.level, rate_hint: LEVELS[row.level - 1]?.rate } });
    return new Response(wav as BodyInit, { headers: { "Content-Type": "audio/wav", "Cache-Control": "private, max-age=86400", "X-Voice-Model": model } });
  } catch (err) {
    const e = err instanceof AnalysisError ? err : new AnalysisError("gemini_tts_failed", "The AI voice couldn't be generated.", 502);
    return jsonError(e.status, e.code, e.message);
  }
}
