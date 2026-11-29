import type { NextRequest } from "next/server";
import { z } from "zod";
import { AnalysisError } from "@/lib/server/analysis-llm";
import { getGemini } from "@/lib/server/gemini";
import { synthesize } from "@/lib/server/gemini-tts";
import { checkAiTextLimit } from "@/lib/server/limits";
import { jsonError, requireUser } from "@/lib/server/request";
import { sentenceById } from "@/lib/shadowing/sentences";

export const runtime = "nodejs";
export const maxDuration = 30;

const bodySchema = z.object({ sentenceId: z.string().max(40) });

/** Natural reference audio for a shadowing sentence (Gemini TTS, one voice). Only the app's own sentences. */
export async function POST(request: NextRequest) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, userId } = auth;
  const ai = getGemini();
  if (!ai) return jsonError(503, "gemini_not_configured", "AI voices need GEMINI_API_KEY.");
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  const sentence = parsed.success ? sentenceById(parsed.data.sentenceId) : undefined;
  if (!sentence) return jsonError(400, "bad_request", "Unknown sentence.");

  const limit = await checkAiTextLimit(supabase, userId);
  if (!limit.ok) return jsonError(429, limit.code, limit.message);

  try {
    const { wav, model } = await synthesize(ai, {
      kind: "single",
      text: sentence.text,
      style: "Say this sentence naturally, like a friendly American in everyday conversation (General American accent, normal pace, natural rhythm and linking):",
    });
    await supabase.from("usage_logs").insert({ user_id: userId, provider: "google", operation: "tts.generate", model, units: { kind: "shadowing", bytes: wav.length } });
    return new Response(wav as BodyInit, { headers: { "Content-Type": "audio/wav", "Cache-Control": "private, max-age=86400", "X-Voice-Model": model } });
  } catch (err) {
    const e = err instanceof AnalysisError ? err : new AnalysisError("gemini_tts_failed", "The AI voice couldn't be generated.", 502);
    return jsonError(e.status, e.code, e.message);
  }
}
