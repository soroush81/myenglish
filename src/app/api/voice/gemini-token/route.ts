import { Modality } from "@google/genai";
import { NextResponse, type NextRequest } from "next/server";
import { describeGeminiError, getGemini, resolveGeminiLiveModel } from "@/lib/server/gemini";
import { jsonError, requireUser } from "@/lib/server/request";
import { logVoiceUsage, prepareVoiceSession } from "@/lib/server/voice-session";
import { getServerConfig } from "@/lib/server-env";
import { geminiTokenSchema, type GeminiTokenResponse } from "@/lib/voice/api-schemas";

export const runtime = "nodejs";
export const maxDuration = 30;

/**
 * Issues a single-use Gemini Live ephemeral token for the browser. The real GEMINI_API_KEY stays on the
 * server. The token locks the model and the full Live config (Alex's instructions, audio output,
 * transcription), so the browser can't change them, and it can only start one session within 60 seconds.
 */
export async function POST(request: NextRequest) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, userId } = auth;

  const ai = getGemini();
  if (!ai) return jsonError(503, "gemini_not_configured", "Live voice with Gemini needs GEMINI_API_KEY on the server.");

  const parsed = geminiTokenSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "bad_request", "Invalid session request.");
  const { learningSessionId, history, resumeHandle } = parsed.data;

  let model: string | null;
  try {
    model = await resolveGeminiLiveModel(ai);
  } catch (err) {
    const e = describeGeminiError(err);
    return jsonError(e.status, e.code, e.message);
  }
  if (!model) return jsonError(502, "gemini_model", "No Gemini model with Live API support is available to this key.");

  const prep = await prepareVoiceSession(supabase, userId, { learningSessionId, provider: "google-gemini-live", model });
  if ("error" in prep) return prep.error;

  // Without a resumption handle, restore context after a reconnect from the saved transcript.
  const restored =
    !resumeHandle && history?.length
      ? `\n\n# Conversation so far (the connection dropped and was restored; continue naturally, don't greet again)\n${history
          .map((t) => `${t.speaker === "user" ? "Learner" : "Alex"}: ${t.text}`)
          .join("\n")}`
      : "";
  const voice = getServerConfig().geminiVoice;
  const now = Date.now();

  try {
    const token = await ai.authTokens.create({
      config: {
        uses: 1,
        newSessionExpireTime: new Date(now + 60_000).toISOString(),
        expireTime: new Date(now + (prep.maxSessionSeconds + 300) * 1000).toISOString(),
        liveConnectConstraints: {
          model,
          config: {
            responseModalities: [Modality.AUDIO],
            systemInstruction: prep.instructions + restored,
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            sessionResumption: resumeHandle ? { handle: resumeHandle } : {},
            contextWindowCompression: { slidingWindow: {} },
            ...(voice ? { speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } } : {}),
          },
        },
        lockAdditionalFields: [],
      },
    });
    if (!token.name) throw new Error("empty token");

    await logVoiceUsage(supabase, { userId, provider: "google", model, sessionId: prep.learningSessionId, reconnect: prep.isReconnect });
    const body: GeminiTokenResponse = {
      token: token.name,
      model,
      learningSessionId: prep.learningSessionId,
      topic: { id: prep.topic.id, category: prep.topic.category },
      maxSessionSeconds: prep.maxSessionSeconds,
    };
    return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const e = describeGeminiError(err);
    console.error("[voice/gemini-token] token create failed", { code: e.code, status: (err as { status?: number })?.status });
    await logVoiceUsage(supabase, {
      userId, provider: "google", model, sessionId: prep.learningSessionId, reconnect: prep.isReconnect, status: "error", errorCode: e.code,
    });
    await prep.abandonIfNew();
    return jsonError(e.status, e.code, e.message);
  }
}
