import "server-only";

import type { ServerSupabase } from "@/lib/supabase/server";

export type CoachMemory = { facts: string[]; recentTopicIds: string[] };

/**
 * Retrieves long-term learning memory from the database (never from conversational context alone)
 * so Alex can personalize each new conversation. Read errors degrade to "no memory", never fake memory.
 */
export async function loadCoachMemory(supabase: ServerSupabase, userId: string): Promise<CoachMemory> {
  const [memories, mistakes, sessions] = await Promise.all([
    supabase
      .from("learning_memory")
      .select("memory_type, content, weight, expires_at")
      .eq("user_id", userId)
      .order("weight", { ascending: false })
      .limit(20),
    supabase
      .from("mistakes")
      .select("original_text, corrected_text, occurrences")
      .eq("user_id", userId)
      .is("resolved_at", null)
      .in("severity", ["error", "unnatural"])
      .gte("occurrences", 2)
      .order("occurrences", { ascending: false })
      .limit(5),
    supabase
      .from("learning_sessions")
      .select("topic")
      .eq("user_id", userId)
      .not("topic", "is", null)
      .order("created_at", { ascending: false })
      .limit(8),
  ]);

  const now = Date.now();
  const facts: string[] = [];
  for (const m of memories.data ?? []) {
    if (m.expires_at && Date.parse(m.expires_at) < now) continue;
    facts.push(`${m.memory_type.replace(/_/g, " ")}: ${m.content}`);
  }
  for (const m of mistakes.data ?? []) {
    facts.push(`recurring mistake (${m.occurrences}×): says "${m.original_text}" instead of "${m.corrected_text}"`);
  }
  return {
    facts: facts.slice(0, 12),
    recentTopicIds: (sessions.data ?? []).map((s) => s.topic).filter((t): t is string => Boolean(t)),
  };
}
