import { NextResponse, type NextRequest } from "next/server";
import { jsonError, requireUser } from "@/lib/server/request";
import { addVocabularySchema } from "@/lib/vocabulary/schemas";

export const runtime = "nodejs";


/** Add an expression to the library and schedule its first review for tomorrow. */
export async function POST(request: NextRequest) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, userId } = auth;
  const parsed = addVocabularySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "bad_request", parsed.error.issues[0]?.message ?? "Invalid expression.");

  const { data, error } = await supabase
    .from("vocabulary")
    .insert({ ...parsed.data, meaning_fa: parsed.data.meaning_fa ?? null, example: parsed.data.example ?? null, context: parsed.data.context ?? null, user_id: userId })
    .select("id")
    .single();
  if (error) {
    if (error.code === "23505") return jsonError(409, "duplicate", "That expression is already in your library.");
    return jsonError(500, "db_error", "Couldn't save the expression.");
  }
  await supabase.from("review_schedule").insert({ user_id: userId, vocabulary_id: data.id, due_at: new Date(Date.now() + 86_400_000).toISOString() });
  return NextResponse.json({ id: data.id });
}
