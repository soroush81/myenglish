import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import type { InitialItem } from "openai/resources/live/live";
import { describeOpenAIError, getOpenAI } from "@/lib/server/openai";
import { jsonError, requireUser } from "@/lib/server/request";
import { logVoiceUsage, prepareVoiceSession } from "@/lib/server/voice-session";
import { getServerConfig } from "@/lib/server-env";
import { createVoiceSessionSchema, type CreateVoiceSessionResponse } from "@/lib/voice/api-schemas";

export const runtime = "nodejs";
export const maxDuration = 30;

/**
 * Creates a GPT-Live WebRTC session. The browser sends its SDP offer; we create the session server-side
 * with our API key (POST /v1/live/sessions) and return the SDP answer. The key never reaches the browser,
 * and GPT-Live has no client secrets to leak.
 */
export async function POST(request: NextRequest) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, userId } = auth;

  const openai = getOpenAI();
  if (!openai) {
    return jsonError(503, "openai_not_configured", "Live voice with OpenAI needs OPENAI_API_KEY on the server.");
  }

  const parsed = createVoiceSessionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "bad_request", "Invalid session request.");
  const { sdp, learningSessionId, history } = parsed.data;

  const cfg = getServerConfig();
  const prep = await prepareVoiceSession(supabase, userId, { learningSessionId, provider: "openai-gpt-live", model: cfg.liveModel });
  if ("error" in prep) return prep.error;

  try {
    const live = await openai.live.create({
      session: {
        model: cfg.liveModel,
        instructions: prep.instructions,
        audio: { output: { voice: cfg.voice } },
        // Reconnect: restore the conversation so far as text history.
        input: history?.length ? reconnectHistory(history) : undefined,
        // Stable, non-reversible identifier for OpenAI abuse monitoring (no email or name).
        safety_identifier: createHash("sha256").update(`efos:${userId}`).digest("hex").slice(0, 32),
        // The browser may only mute/unmute/close. It can't rewrite instructions or inject context.
        client: {
          data_channel: {
            allowed_client_events: ["session.input_audio.mute", "session.input_audio.unmute", "session.close"],
          },
        },
      },
      transport: { type: "webrtc", sdp },
    });

    await Promise.all([
      supabase.from("learning_sessions").update({ provider_session_id: live.session.id, status: "active" }).eq("id", prep.learningSessionId),
      logVoiceUsage(supabase, { userId, provider: "openai", model: cfg.liveModel, sessionId: prep.learningSessionId, reconnect: prep.isReconnect }),
    ]);

    const body: CreateVoiceSessionResponse = {
      sdp: live.transport.sdp,
      learningSessionId: prep.learningSessionId,
      providerSessionId: live.session.id,
      model: cfg.liveModel,
      topic: { id: prep.topic.id, category: prep.topic.category },
      maxSessionSeconds: prep.maxSessionSeconds,
    };
    return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const e = describeOpenAIError(err);
    console.error("[voice/session] live.create failed", { code: e.code, status: (err as { status?: number })?.status });
    await logVoiceUsage(supabase, {
      userId, provider: "openai", model: cfg.liveModel, sessionId: prep.learningSessionId, reconnect: prep.isReconnect, status: "error", errorCode: e.code,
    });
    await prep.abandonIfNew();
    return jsonError(e.status, e.code, e.message);
  }
}

function reconnectHistory(history: { speaker: "user" | "coach"; text: string }[]): InitialItem[] {
  const items: InitialItem[] = [
    {
      role: "developer",
      content: [{ type: "input_text", text: "The connection dropped and was restored. Continue the same conversation naturally; don't greet again." }],
    },
  ];
  for (const t of history) {
    items.push(
      t.speaker === "user"
        ? { role: "user", content: [{ type: "input_text", text: t.text }] }
        : { role: "assistant", content: [{ type: "output_text", text: t.text }] },
    );
  }
  return items;
}
