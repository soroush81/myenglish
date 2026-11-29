import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { AnalysisError, withGeminiTextModel } from "@/lib/server/analysis-llm";
import { toGeminiJsonSchema } from "@/lib/analysis/json-schema";
import { describeGeminiError, getGemini } from "@/lib/server/gemini";
import { checkAiTextLimit } from "@/lib/server/limits";
import { jsonError, requireUser } from "@/lib/server/request";
import { attemptFeedback, compareAttempt } from "@/lib/shadowing/compare";
import { FEATURES, sentenceById } from "@/lib/shadowing/sentences";

export const runtime = "nodejs";
export const maxDuration = 30;

const MAX_BYTES = 2 * 1024 * 1024;
const AUDIO_TYPES = /^audio\/(webm|ogg|mp4|mpeg|wav|x-wav|aac|m4a|x-m4a)(;.*)?$/;
const transcriptSchema = z.object({ transcript: z.string().describe("Verbatim transcription of the speech") });

const INSTRUCTION = `Transcribe this short English recording VERBATIM. Write exactly the words you hear, as an American listener would understand them.
Do NOT correct grammar, do NOT fix mispronounced words to what the speaker probably meant, and do NOT use any expected text.
If a word is unclear, write the word it actually sounds like. If there is no speech, return an empty transcript.`;

/**
 * Shadowing attempt: the recording is transcribed (Gemini, audio understanding) and compared word-by-word with the target.
 * The audio is processed in memory and never stored. Result = intelligibility per word, not phoneme scores.
 */
export async function POST(request: NextRequest) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, userId } = auth;
  const aiLimit = await checkAiTextLimit(supabase, userId);
  if (!aiLimit.ok) return jsonError(429, aiLimit.code, aiLimit.message, aiLimit.retryAfterSeconds ? { "Retry-After": String(aiLimit.retryAfterSeconds) } : undefined);

  const ai = getGemini();
  if (!ai) return jsonError(503, "gemini_not_configured", "Shadowing feedback needs GEMINI_API_KEY on the server.");

  const form = await request.formData().catch(() => null);
  const audio = form?.get("audio");
  const sentence = sentenceById(String(form?.get("sentenceId") ?? ""));
  const selfRating = Number(form?.get("selfRating") ?? NaN);
  if (!sentence) return jsonError(400, "bad_request", "Unknown sentence.");
  if (!(audio instanceof Blob) || audio.size === 0) return jsonError(400, "bad_request", "No recording received.");
  if (audio.size > MAX_BYTES) return jsonError(413, "too_large", "Recording is too long. Keep it under about 20 seconds.");
  const mimeType = (audio.type || "audio/webm").toLowerCase();
  if (!AUDIO_TYPES.test(mimeType)) return jsonError(415, "bad_audio", "Unsupported audio format.");

  let transcript: string;
  let model: string;
  try {
    const audioData = Buffer.from(await audio.arrayBuffer()).toString("base64");
    const r = await withGeminiTextModel(ai, async (m) => {
      const res = await ai.models.generateContent({
        model: m,
        contents: [
          {
            role: "user",
            parts: [{ inlineData: { mimeType: mimeType.split(";")[0], data: audioData } }, { text: INSTRUCTION }],
          },
        ],
        config: { responseMimeType: "application/json", responseJsonSchema: toGeminiJsonSchema(z.toJSONSchema(transcriptSchema)), temperature: 0 },
      });
      return transcriptSchema.parse(JSON.parse(res.text ?? "{}")).transcript.trim();
    });
    transcript = r.result;
    model = r.model;
  } catch (err) {
    const e = err instanceof AnalysisError ? err : describeGeminiError(err);
    return jsonError(e.status ?? 502, e.code ?? "transcription_failed", e.message ?? "Couldn't transcribe the recording.");
  }

  const result = compareAttempt(sentence.text, transcript);
  const feature = FEATURES.find((f) => f.id === sentence.feature)!;
  const feedback = attemptFeedback(result, sentence.focus, feature.tip);

  const { error } = await supabase.from("pronunciation_attempts").insert({
    user_id: userId,
    target_text: sentence.text,
    focus_feature: sentence.feature,
    recognized_text: transcript,
    match_ratio: result.matchRatio,
    measured_by: "transcription_match",
    feedback: { lines: feedback.lines, missed_focus: feedback.missedFocus, problem_words: result.problemWords, sentence_id: sentence.id },
    self_rating: Number.isInteger(selfRating) && selfRating >= 1 && selfRating <= 5 ? selfRating : null,
  });
  await supabase.from("usage_logs").insert({ user_id: userId, provider: "google", operation: "shadowing.transcribe", model, units: { bytes: audio.size } });

  return NextResponse.json({
    transcript,
    matchRatio: result.matchRatio,
    words: result.words,
    feedback: feedback.lines,
    missedFocus: feedback.missedFocus,
    saved: !error,
  });
}
