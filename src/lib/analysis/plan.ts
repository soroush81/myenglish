import type { MistakeCategory, MistakeSeverity, Skill, Vocabulary, VocabKind } from "@/lib/db/types";
import { responseSpeedScore, type TranscriptMetrics } from "./metrics";
import type { SessionAnalysis } from "./schema";

/** What already exists for this learner, fetched before planning. */
export type ExistingState = {
  mistakes: { id: string; pattern_key: string; occurrences: number }[];
  vocabulary: { id: string; expression: string; active_use_count: number }[];
  memory: { id: string; memory_type: string; key: string; weight: number }[];
};

export type PersistencePlan = {
  mistakeInserts: {
    category: MistakeCategory;
    severity: MistakeSeverity;
    original_text: string;
    corrected_text: string;
    natural_alternative: string;
    explanation: string;
    explanation_fa: string | null;
    practice_exercise: string;
    pattern_key: string;
    schedule: boolean;
  }[];
  mistakeUpdates: { id: string; occurrences: number }[];
  vocabularyInserts: {
    expression: string;
    kind: VocabKind;
    meaning: string;
    meaning_fa: string | null;
    example: string;
    register: Vocabulary["register"];
    difficulty: Vocabulary["difficulty"];
    active_use_count: number;
  }[];
  vocabularyActiveUse: { id: string; active_use_count: number }[];
  assessments: { skill: Skill; score: number; method: "transcript_analysis" | "timing_measurement"; confidence: "low" | "medium"; evidence: Record<string, unknown> }[];
  memoryUpserts: { existingId: string | null; memory_type: string; key: string; content: string; weight: number }[];
};

const normPattern = (k: string) =>
  k
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 80) || "unspecified";

const normExpr = (s: string) => s.toLowerCase().trim().replace(/\s+/g, " ");

/**
 * Turn one analysis into concrete, de-duplicated writes:
 * - mistakes with a known pattern increment occurrences (recurring) instead of duplicating;
 *   only real errors and unnatural phrasing get a spaced-repetition review
 * - expressions already in the library are not duplicated; correct use by the learner counts as active use
 * - AI scores are stored as transcript-based assessments (single conversation → medium confidence at most);
 *   response speed only when actually measured
 */
export function planPersistence(analysis: SessionAnalysis, metrics: TranscriptMetrics, existing: ExistingState): PersistencePlan {
  const plan: PersistencePlan = {
    mistakeInserts: [],
    mistakeUpdates: [],
    vocabularyInserts: [],
    vocabularyActiveUse: [],
    assessments: [],
    memoryUpserts: [],
  };

  const byPattern = new Map(existing.mistakes.map((m) => [m.pattern_key, m]));
  const seenPatterns = new Set<string>();
  for (const m of analysis.mistakes) {
    const key = normPattern(m.pattern_key);
    if (seenPatterns.has(key)) continue; // same pattern twice in one session counts once
    seenPatterns.add(key);
    const prior = byPattern.get(key);
    if (prior) {
      plan.mistakeUpdates.push({ id: prior.id, occurrences: prior.occurrences + 1 });
      continue;
    }
    plan.mistakeInserts.push({
      category: m.category,
      severity: m.severity,
      original_text: m.original.slice(0, 1000),
      corrected_text: m.corrected.slice(0, 1000),
      natural_alternative: m.natural_alternative.slice(0, 1000),
      explanation: m.explanation.slice(0, 2000),
      explanation_fa: m.explanation_fa?.slice(0, 2000) ?? null,
      practice_exercise: m.practice_exercise.slice(0, 1000),
      pattern_key: key,
      schedule: m.severity === "error" || m.severity === "unnatural",
    });
  }

  const vocab = new Map(existing.vocabulary.map((v) => [normExpr(v.expression), v]));
  const seenExpr = new Set<string>();
  for (const e of analysis.expressions) {
    const key = normExpr(e.expression);
    if (!key || seenExpr.has(key)) continue;
    seenExpr.add(key);
    const prior = vocab.get(key);
    if (prior) {
      if (e.used_by_learner) plan.vocabularyActiveUse.push({ id: prior.id, active_use_count: prior.active_use_count + 1 });
      continue;
    }
    plan.vocabularyInserts.push({
      expression: e.expression.trim().slice(0, 200),
      kind: e.kind,
      meaning: e.meaning.slice(0, 1000),
      meaning_fa: e.meaning_fa?.slice(0, 1000) ?? null,
      example: e.example.slice(0, 1000),
      register: e.register,
      difficulty: e.difficulty,
      active_use_count: e.used_by_learner ? 1 : 0,
    });
  }

  const s = analysis.scores;
  const evidence = (r: { rationale: string }) => ({ rationale: r.rationale, user_words: metrics.userWords, user_turns: metrics.userTurns });
  // A single conversation is limited evidence: never claim high confidence; low for short conversations.
  const confidence = metrics.userWords >= 250 ? "medium" : "low";
  const add = (skill: Skill, r: { score: number; rationale: string }) =>
    plan.assessments.push({ skill, score: clamp(r.score), method: "transcript_analysis", confidence, evidence: evidence(r) });
  add("speaking_fluency", s.fluency);
  add("grammar_accuracy", s.grammar_accuracy);
  add("naturalness", s.naturalness);
  add("vocabulary_activation", s.vocabulary_range);
  const speed = responseSpeedScore(metrics);
  if (speed !== null) {
    plan.assessments.push({
      skill: "response_speed",
      score: speed,
      method: "timing_measurement",
      confidence: "low", // transcript timing approximates real speaking latency
      evidence: { median_latency_ms: metrics.medianResponseLatencyMs, samples: metrics.latencySamples },
    });
  }

  const mem = new Map(existing.memory.map((m) => [`${m.memory_type}:${m.key}`, m]));
  for (const m of analysis.memory) {
    const key = normPattern(m.key);
    const prior = mem.get(`${m.type}:${key}`);
    plan.memoryUpserts.push({
      existingId: prior?.id ?? null,
      memory_type: m.type,
      key,
      content: m.content.slice(0, 1000),
      weight: Math.min(10, (prior?.weight ?? 0) + 1),
    });
  }
  // Recurring mistakes become memory so Alex can work on them next time.
  for (const u of plan.mistakeUpdates) {
    const m = existing.mistakes.find((x) => x.id === u.id)!;
    const k = `recurring_mistake:${m.pattern_key}`;
    if (mem.has(k) || plan.memoryUpserts.some((x) => `${x.memory_type}:${x.key}` === k)) continue;
    const a = analysis.mistakes.find((x) => normPattern(x.pattern_key) === m.pattern_key);
    if (!a) continue;
    plan.memoryUpserts.push({
      existingId: null,
      memory_type: "recurring_mistake",
      key: m.pattern_key,
      content: `Repeats "${a.original}" → should be "${a.corrected}"`.slice(0, 1000),
      weight: Math.min(10, u.occurrences),
    });
  }

  return plan;
}

function clamp(n: number) {
  return Math.max(0, Math.min(100, Math.round(n * 10) / 10));
}
