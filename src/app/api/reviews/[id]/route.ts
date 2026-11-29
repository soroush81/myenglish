import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { masteryFor, scheduleReview } from "@/lib/learning/srs";
import { jsonError, requireUser, UUID_RE } from "@/lib/server/request";

export const runtime = "nodejs";

const bodySchema = z.object({ grade: z.union([z.literal(1), z.literal(3), z.literal(4), z.literal(5)]) });

/** Grade one spaced-repetition item (self-assessed recall) and reschedule it. */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/reviews/[id]">) {
  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) return jsonError(400, "bad_request", "Invalid review id.");
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, userId } = auth;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "bad_request", "Invalid grade.");

  const { data: item } = await supabase.from("review_schedule").select("*").eq("id", id).eq("user_id", userId).maybeSingle();
  if (!item) return jsonError(404, "not_found", "Review item not found.");

  const next = scheduleReview(
    { ease_factor: Number(item.ease_factor), interval_days: item.interval_days, repetitions: item.repetitions, lapses: item.lapses },
    parsed.data.grade,
  );
  const { error } = await supabase
    .from("review_schedule")
    .update({ ...next, last_reviewed_at: new Date().toISOString() })
    .eq("id", id);
  if (error) return jsonError(500, "db_error", "Couldn't save the review.");

  const mastery = masteryFor(next);
  if (item.vocabulary_id) {
    const { data: v } = await supabase.from("vocabulary").select("failed_use_count").eq("id", item.vocabulary_id).maybeSingle();
    await supabase
      .from("vocabulary")
      .update({
        mastery_status: mastery,
        // Failing to produce the expression from its meaning counts as a failed use.
        ...(parsed.data.grade < 3 && v ? { failed_use_count: v.failed_use_count + 1 } : {}),
      })
      .eq("id", item.vocabulary_id);
  }
  if (item.mistake_id && mastery === "mastered") {
    await supabase.from("mistakes").update({ resolved_at: new Date().toISOString() }).eq("id", item.mistake_id);
  }

  return NextResponse.json({ dueAt: next.due_at, intervalDays: next.interval_days, mastery });
}
