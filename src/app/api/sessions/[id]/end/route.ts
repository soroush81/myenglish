import { NextResponse, type NextRequest } from "next/server";
import { estimateLiveCostUsd } from "@/lib/server/limits";
import { jsonError, requireUser, UUID_RE } from "@/lib/server/request";
import { endSessionSchema } from "@/lib/voice/api-schemas";

export const runtime = "nodejs";

/**
 * Ends a speaking session: records real practice time (capped server-side by wall-clock time),
 * logs usage for cost monitoring, and marks the session completed. Idempotent.
 */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/sessions/[id]/end">) {
  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) return jsonError(400, "bad_request", "Invalid session id.");
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, userId } = auth;

  // sendBeacon posts text/plain; parse the raw body either way.
  const raw = await request.text().catch(() => "");
  let json: unknown = null;
  try {
    json = JSON.parse(raw);
  } catch {
    /* handled below */
  }
  const parsed = endSessionSchema.safeParse(json);
  if (!parsed.success) return jsonError(400, "bad_request", "Invalid end request.");
  const { activeSeconds, usageSeconds, reason } = parsed.data;

  const { data: session } = await supabase
    .from("learning_sessions")
    .select("id, status, active_seconds, voice_model")
    .eq("id", id)
    .eq("user_id", userId)
    .maybeSingle();
  if (!session) return jsonError(404, "not_found", "Session not found.");
  if (session.status === "completed" || session.status === "abandoned") {
    return NextResponse.json({ status: session.status, recordedSeconds: session.active_seconds });
  }

  // activeSeconds is the session total so far; only the not-yet-recorded part is added.
  const delta = Math.max(0, activeSeconds - session.active_seconds);
  const { data: added, error: rpcError } = await supabase.rpc("record_practice_time", {
    p_session_id: id,
    p_activity: "speaking",
    p_seconds: delta,
  });
  if (rpcError) return jsonError(500, "db_error", "Couldn't record practice time.");

  const { count } = await supabase
    .from("conversation_turns")
    .select("id", { count: "exact", head: true })
    .eq("session_id", id);
  const turnCount = count ?? 0;
  const status = turnCount > 0 ? "completed" : "abandoned";
  const billable = usageSeconds ?? activeSeconds;

  await Promise.all([
    supabase.from("learning_sessions").update({ status, ended_at: new Date().toISOString() }).eq("id", id),
    supabase.from("usage_logs").insert({
      user_id: userId,
      provider: "openai",
      operation: "live.session.usage",
      model: session.voice_model,
      session_id: id,
      units: { seconds: billable, reported_by: usageSeconds != null ? "provider" : "client_timer", end_reason: reason },
      estimated_cost_usd: estimateLiveCostUsd(billable),
    }),
  ]);

  return NextResponse.json({ status, recordedSeconds: session.active_seconds + (added ?? 0), turns: turnCount });
}
