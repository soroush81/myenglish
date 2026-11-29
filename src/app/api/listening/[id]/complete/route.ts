import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { scoreListening, type ListeningExercise } from "@/lib/listening/exercise";
import { jsonError, requireUser, UUID_RE } from "@/lib/server/request";

export const runtime = "nodejs";

const bodySchema = z.object({
  answers: z.array(z.number().int().min(0).max(3).nullable()).max(10),
  reasons: z.array(z.enum(["vocabulary", "connected_speech", "speed", "other"]).nullable()).max(10),
  playbackRate: z.number().min(0.5).max(1.5),
  replays: z.number().int().min(0).max(500),
  usedTranscript: z.boolean(),
});

const MISS_LABEL = { vocabulary: "unknown words", connected_speech: "words running together", speed: "speech too fast", other: "other" } as const;

/** Scores on the server against the stored answer key and records the result, assessment and difficulty memory. */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/listening/[id]/complete">) {
  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) return jsonError(400, "bad_request", "Invalid exercise id.");
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, userId } = auth;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "bad_request", "Invalid answers.");

  const { data: row } = await supabase.from("listening_exercises").select("id, level, questions, completed_at").eq("id", id).eq("user_id", userId).maybeSingle();
  if (!row) return jsonError(404, "not_found", "Exercise not found.");
  if (row.completed_at) return jsonError(409, "already_completed", "This exercise was already submitted.");

  const stored = row.questions as unknown as { questions: ListeningExercise["questions"] };
  const { answers, reasons, playbackRate, replays, usedTranscript } = parsed.data;
  const result = scoreListening(stored.questions, answers, reasons);

  await supabase
    .from("listening_exercises")
    .update({
      answers: answers as never,
      score: result.score,
      misunderstandings: result.misses as never,
      playback_rate: playbackRate,
      replays,
      used_transcript: usedTranscript,
      completed_at: new Date().toISOString(),
    })
    .eq("id", id);

  // One exercise is limited evidence; slowed audio or reading the transcript first makes it weaker still.
  await supabase.from("skill_assessments").insert({
    user_id: userId,
    skill: "listening_comprehension",
    score: result.score,
    method: "listening_quiz",
    confidence: "low",
    sample_size: result.total,
    evidence: { level: row.level, correct: result.correct, total: result.total, playback_rate: playbackRate, used_transcript: usedTranscript, synthetic_audio: true },
  });

  if (result.mainDifficulty && result.mainDifficulty !== "other") {
    await supabase.from("learning_memory").upsert(
      {
        user_id: userId,
        memory_type: "listening_difficulty",
        key: result.mainDifficulty,
        content: `Listening: misses mostly caused by ${MISS_LABEL[result.mainDifficulty]} (level ${row.level}).`,
        weight: 1,
      },
      { onConflict: "user_id,memory_type,key" },
    );
  }
  return NextResponse.json(result);
}
