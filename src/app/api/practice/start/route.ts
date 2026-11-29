import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { localDate } from "@/lib/learning/curriculum";
import { jsonError, requireUser } from "@/lib/server/request";

export const runtime = "nodejs";

const bodySchema = z.object({ activity: z.enum(["listening", "shadowing", "expressions", "recall"]) });

/** Starts a tracked practice session for a non-voice activity. Time is recorded via /progress. */
export async function POST(request: NextRequest) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, userId } = auth;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "bad_request", "Invalid activity.");

  const { data: profile } = await supabase.from("profiles").select("timezone").eq("id", userId).maybeSingle();
  const { data, error } = await supabase
    .from("learning_sessions")
    .insert({
      user_id: userId,
      kind: parsed.data.activity,
      status: "active",
      session_date: localDate(profile?.timezone ?? "UTC"),
      started_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (error || !data) return jsonError(500, "db_error", "Couldn't start the practice session.");
  return NextResponse.json({ id: data.id });
}
