import "server-only";

import { reviewPriority } from "@/lib/learning/srs";
import type { Mistake, Vocabulary } from "@/lib/db/types";
import { getViewer } from "./auth";

export type ReviewCard =
  | {
      reviewId: string;
      type: "vocabulary";
      item: Pick<Vocabulary, "id" | "expression" | "kind" | "meaning" | "meaning_fa" | "example" | "context" | "register">;
    }
  | {
      reviewId: string;
      type: "mistake";
      item: Pick<Mistake, "id" | "original_text" | "corrected_text" | "natural_alternative" | "explanation" | "explanation_fa" | "occurrences">;
    };

export type LibraryItem = Pick<
  Vocabulary,
  "id" | "expression" | "kind" | "meaning" | "meaning_fa" | "example" | "context" | "register" | "difficulty" | "source" | "learned_at" | "mastery_status" | "active_use_count" | "failed_use_count"
> & { due_at: string | null };

export async function getVocabularyPageData() {
  const { supabase, userId, profile } = await getViewer();
  const nowIso = new Date().toISOString();

  const [{ data: vocab }, { data: due }, { count: upcoming }] = await Promise.all([
    supabase
      .from("vocabulary")
      .select("id, expression, kind, meaning, meaning_fa, example, context, register, difficulty, source, learned_at, mastery_status, active_use_count, failed_use_count")
      .eq("user_id", userId)
      .order("learned_at", { ascending: false })
      .limit(1000),
    supabase.from("review_schedule").select("id, vocabulary_id, mistake_id, due_at, lapses").eq("user_id", userId).lte("due_at", nowIso).limit(200),
    supabase.from("review_schedule").select("id", { count: "exact", head: true }).eq("user_id", userId).gt("due_at", nowIso),
  ]);
  const { data: schedules } = await supabase.from("review_schedule").select("vocabulary_id, due_at").eq("user_id", userId).not("vocabulary_id", "is", null).limit(1000);
  const dueByVocab = new Map((schedules ?? []).map((s) => [s.vocabulary_id, s.due_at]));

  const mistakeIds = (due ?? []).map((d) => d.mistake_id).filter((x): x is string => Boolean(x));
  const { data: mistakes } = mistakeIds.length
    ? await supabase
        .from("mistakes")
        .select("id, original_text, corrected_text, natural_alternative, explanation, explanation_fa, occurrences")
        .in("id", mistakeIds)
    : { data: [] as ReviewCard["item"][] };

  const vocabById = new Map((vocab ?? []).map((v) => [v.id, v]));
  const mistakeById = new Map((mistakes ?? []).map((m) => [(m as { id: string }).id, m]));
  const now = Date.now();
  const queue: (ReviewCard & { priority: number })[] = [];
  for (const d of due ?? []) {
    if (d.vocabulary_id && vocabById.has(d.vocabulary_id)) {
      const v = vocabById.get(d.vocabulary_id)!;
      queue.push({
        reviewId: d.id,
        type: "vocabulary",
        item: v,
        priority: reviewPriority({ due_at: d.due_at, lapses: d.lapses, failed_use_count: v.failed_use_count }, now),
      });
    } else if (d.mistake_id && mistakeById.has(d.mistake_id)) {
      const m = mistakeById.get(d.mistake_id) as Extract<ReviewCard, { type: "mistake" }>["item"];
      queue.push({ reviewId: d.id, type: "mistake", item: m, priority: reviewPriority({ due_at: d.due_at, lapses: d.lapses, occurrences: m.occurrences }, now) });
    }
  }
  queue.sort((a, b) => b.priority - a.priority);

  const library: LibraryItem[] = (vocab ?? []).map((v) => ({ ...v, due_at: dueByVocab.get(v.id) ?? null }));
  return {
    library,
    queue: queue.slice(0, 40).map((c) => { const { priority, ...card } = c; void priority; return card as ReviewCard; }),
    dueCount: queue.length,
    upcomingCount: upcoming ?? 0,
    persianSupport: profile?.persian_support_level ?? 2,
  };
}
