import { NextResponse, type NextRequest } from "next/server";
import { jsonError, requireUser, UUID_RE } from "@/lib/server/request";
import { saveTurnsSchema } from "@/lib/voice/api-schemas";

export const runtime = "nodejs";

/** Persists finished transcript turns (idempotent upsert on session + turn index). */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/sessions/[id]/turns">) {
  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) return jsonError(400, "bad_request", "Invalid session id.");
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, userId } = auth;

  const parsed = saveTurnsSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "bad_request", "Invalid turns.");

  // Response latency: the gap between the coach finishing and the learner starting to speak.
  const { data: prev } = await supabase
    .from("conversation_turns")
    .select("turn_index, speaker, ended_ms")
    .eq("session_id", id)
    .lt("turn_index", Math.min(...parsed.data.turns.map((t) => t.index)))
    .order("turn_index", { ascending: false })
    .limit(1)
    .maybeSingle();

  const sorted = [...parsed.data.turns].sort((a, b) => a.index - b.index);
  let last: { speaker: string; endMs: number | null } | null = prev ? { speaker: prev.speaker, endMs: prev.ended_ms } : null;
  const rows = sorted.map((t) => {
    const latency =
      t.speaker === "user" && last?.speaker === "coach" && last.endMs != null && t.startMs != null && t.startMs >= last.endMs
        ? Math.min(t.startMs - last.endMs, 60_000)
        : null;
    last = { speaker: t.speaker, endMs: t.endMs ?? null };
    return {
      session_id: id,
      user_id: userId,
      turn_index: t.index,
      speaker: t.speaker,
      text: t.text,
      started_ms: t.startMs ?? null,
      ended_ms: t.endMs ?? null,
      response_latency_ms: latency,
    };
  });

  // RLS + ownership trigger reject turns for sessions the user doesn't own.
  const { error } = await supabase.from("conversation_turns").upsert(rows, { onConflict: "session_id,turn_index" });
  if (error) return jsonError(error.code === "42501" ? 403 : 500, "db_error", "Couldn't save the transcript.");
  return NextResponse.json({ saved: rows.length });
}
