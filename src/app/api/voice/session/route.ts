import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import type { InitialItem } from "openai/resources/live/live";
import { localDate } from "@/lib/learning/curriculum";
import { checkVoiceLimits } from "@/lib/server/limits";
import { describeOpenAIError, getOpenAI } from "@/lib/server/openai";
import { jsonError, requireUser } from "@/lib/server/request";
import { getServerConfig } from "@/lib/server-env";
import { buildAlexInstructions } from "@/lib/voice/alex";
import { createVoiceSessionSchema, type CreateVoiceSessionResponse } from "@/lib/voice/api-schemas";
import { loadCoachMemory } from "@/lib/voice/memory";
import { pickTopic, topicById } from "@/lib/voice/topics";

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
    return jsonError(503, "openai_not_configured", "Live voice needs OPENAI_API_KEY on the server. You can try the simulated demo meanwhile.");
  }

  const parsed = createVoiceSessionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "bad_request", "Invalid session request.");
  const { sdp, learningSessionId, history } = parsed.data;

  const limits = await checkVoiceLimits(supabase, userId);
  if (!limits.ok) {
    return jsonError(429, limits.code, limits.message, limits.retryAfterSeconds ? { "Retry-After": String(limits.retryAfterSeconds) } : undefined);
  }

  const cfg = getServerConfig();
  const { data: profile } = await supabase.from("profiles").select("*").eq("id", userId).maybeSingle();
  const memory = await loadCoachMemory(supabase, userId);

  // Continue an existing session on reconnect, or start a new one.
  let session: { id: string; topic: string | null; started_at: string | null; active_seconds: number };
  if (learningSessionId) {
    const { data } = await supabase
      .from("learning_sessions")
      .select("id, topic, started_at, active_seconds, status")
      .eq("id", learningSessionId)
      .eq("user_id", userId)
      .maybeSingle();
    if (!data || !["active", "paused"].includes(data.status)) {
      return jsonError(409, "session_not_active", "That conversation has already ended. Start a new one.");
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
        voice_provider: "openai-gpt-live",
        voice_model: cfg.liveModel,
      })
      .select("id, topic, started_at, active_seconds")
      .single();
    if (error || !data) return jsonError(500, "db_error", "Couldn't create the session. Check that the database migrations are applied.");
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

  try {
    const live = await openai.live.create({
      session: {
        model: cfg.liveModel,
        instructions,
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
      supabase.from("learning_sessions").update({ provider_session_id: live.session.id, status: "active" }).eq("id", session.id),
      supabase.from("usage_logs").insert({
        user_id: userId,
        provider: "openai",
        operation: "live.session.create",
        model: cfg.liveModel,
        session_id: session.id,
        units: { reconnect: Boolean(learningSessionId) },
      }),
    ]);

    const body: CreateVoiceSessionResponse = {
      sdp: live.transport.sdp,
      learningSessionId: session.id,
      providerSessionId: live.session.id,
      model: cfg.liveModel,
      topic: { id: topic.id, category: topic.category },
      maxSessionSeconds,
    };
    return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const e = describeOpenAIError(err);
    console.error("[voice/session] live.create failed", { code: e.code, status: (err as { status?: number })?.status });
    await supabase.from("usage_logs").insert({
      user_id: userId,
      provider: "openai",
      operation: "live.session.create",
      model: cfg.liveModel,
      session_id: session.id,
      status: "error",
      error_code: e.code,
    });
    if (!learningSessionId) {
      // Nothing happened in this session; don't leave an empty active session behind.
      await supabase.from("learning_sessions").update({ status: "abandoned", ended_at: new Date().toISOString() }).eq("id", session.id);
    }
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
