import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import type { Activity } from "@/lib/db/types";
import { jsonError, requireUser, UUID_RE } from "@/lib/server/request";

export const runtime = "nodejs";

const bodySchema = z.object({
  /** Total active seconds measured by the client for this practice session (monotonic). */
  activeSeconds: z.number().int().min(0).max(6 * 3600),
  done: z.boolean().optional(),
});

/**
 * Records practice time for a non-voice session. Only the not-yet-recorded part is added, and
 * record_practice_time() caps it at real elapsed time, so time can't be inflated by the client.
 */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/practice/[id]/progress">) {
  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) return jsonError(400, "bad_request", "Invalid session id.");
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, userId } = auth;

  let json: unknown = null;
  try {
    json = JSON.parse(await request.text()); // sendBeacon sends text
  } catch {
    /* handled below */
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) return jsonError(400, "bad_request", "Invalid progress.");

  const { data: session } = await supabase
    .from("learning_sessions")
    .select("id, kind, status, active_seconds")
    .eq("id", id)
    .eq("user_id", userId)
    .maybeSingle();
  if (!session) return jsonError(404, "not_found", "Session not found.");
  if (session.kind === "daily" || session.kind === "speaking") return jsonError(400, "bad_request", "Use the session's own endpoint.");
  if (session.status !== "active") return NextResponse.json({ recordedSeconds: session.active_seconds, status: session.status });

  const delta = Math.max(0, parsed.data.activeSeconds - session.active_seconds);
  let added = 0;
  if (delta > 0) {
    const { data, error } = await supabase.rpc("record_practice_time", {
      p_session_id: id,
      p_activity: session.kind as Activity,
      p_seconds: delta,
    });
    if (error) return jsonError(500, "db_error", "Couldn't record practice time.");
    added = data ?? 0;
  }
  const total = session.active_seconds + added;
  if (parsed.data.done) {
    await supabase
      .from("learning_sessions")
      .update({ status: total > 0 ? "completed" : "abandoned", ended_at: new Date().toISOString() })
      .eq("id", id);
  }
  return NextResponse.json({ recordedSeconds: total, status: parsed.data.done ? (total > 0 ? "completed" : "abandoned") : "active" });
}
