import { describe, expect, it } from "vitest";
import { z } from "zod";
import { toGeminiJsonSchema } from "@/lib/analysis/json-schema";
import { hasEnoughSpeech, responseSpeedScore, transcriptMetrics, type MetricTurn } from "@/lib/analysis/metrics";
import { planPersistence } from "@/lib/analysis/plan";
import { buildAnalysisPrompt } from "@/lib/analysis/prompt";
import { sessionAnalysisSchema, type SessionAnalysis } from "@/lib/analysis/schema";

const turns: MetricTurn[] = [
  { speaker: "coach", text: "So what did you do this weekend?", response_latency_ms: null },
  { speaker: "user", text: "Um I went to the beach with my friends and you know it was really nice.", response_latency_ms: 900 },
  { speaker: "coach", text: "Nice! Which beach?", response_latency_ms: null },
  { speaker: "user", text: "Zandvoort. It was really nice, really nice weather and the water was cold.", response_latency_ms: 1500 },
  { speaker: "coach", text: "Brave! Did you swim?", response_latency_ms: null },
  { speaker: "user", text: "Yes I am agree that it was crazy but it was really nice to swim a little bit.", response_latency_ms: 2100 },
];

const analysis: SessionAnalysis = {
  summary: "Talked about a beach weekend.",
  practiced: ["storytelling"],
  scores: {
    fluency: { score: 58, rationale: "Steady but short turns." },
    grammar_accuracy: { score: 61.26, rationale: "One agreement error." },
    vocabulary_range: { score: 50, rationale: "Repeats 'really nice'." },
    naturalness: { score: 55, rationale: "Some textbook phrasing." },
    coherence: { score: 70, rationale: "Clear sequence." },
    elaboration: { score: 45, rationale: "Needed prompting." },
  },
  sentence_complexity: "simple",
  mistakes: [
    {
      original: "I am agree", corrected: "I agree", natural_alternative: "Yeah, I'm with you on that",
      explanation: "'agree' is a verb.", explanation_fa: "agree فعل است", category: "grammar", severity: "error",
      pattern_key: "Agree as Verb", practice_exercise: "Say three sentences with 'I agree that…'",
    },
    {
      original: "I am agree", corrected: "I agree", natural_alternative: "Totally",
      explanation: "dup", explanation_fa: null, category: "grammar", severity: "error",
      pattern_key: "agree_as_verb", practice_exercise: "x",
    },
    {
      original: "swim a little bit", corrected: "go for a quick swim", natural_alternative: "take a quick dip",
      explanation: "More idiomatic.", explanation_fa: null, category: "unnatural_phrasing", severity: "optional",
      pattern_key: "quick_dip", practice_exercise: "Use 'take a dip' once.",
    },
  ],
  expressions: [
    { expression: "take a dip", kind: "collocation", meaning: "go for a short swim", meaning_fa: null, example: "We took a dip at Zandvoort.", register: "informal", difficulty: "B2", used_by_learner: false },
    { expression: "Hit the Beach", kind: "expression", meaning: "go to the beach", meaning_fa: null, example: "We hit the beach on Saturday.", register: "informal", difficulty: "B2", used_by_learner: true },
  ],
  repetitive_expressions: ["really nice"],
  strengths: ["Clear story order"],
  weak_areas: ["Overuses 'really nice'"],
  memory: [{ type: "preference", key: "Likes Beaches", content: "Enjoys the Dutch coast." }],
  tomorrow_topic: "Weekend trips on a budget",
  coach_note: "Good storytelling. Push past 'really nice'.",
};

describe("transcript metrics", () => {
  it("measures learner output, talk share, latency, fillers and repetition", () => {
    const m = transcriptMetrics(turns);
    expect(m.userTurns).toBe(3);
    expect(m.userWords).toBeGreaterThan(40);
    expect(m.medianResponseLatencyMs).toBe(1500);
    expect(m.fillers).toMatchObject({ um: 1, "you know": 1 });
    expect(m.repeatedPhrases[0]).toEqual({ phrase: "really nice", count: 4 });
    expect(m.talkShare).toBeGreaterThan(0.7);
    expect(hasEnoughSpeech(m)).toBe(true);
  });

  it("refuses to analyze too little speech", () => {
    expect(hasEnoughSpeech(transcriptMetrics(turns.slice(0, 2)))).toBe(false);
  });

  it("scores response speed only with enough samples", () => {
    expect(responseSpeedScore(transcriptMetrics(turns))).toBe(83); // 100 − (1500−700)/4300×90
    expect(responseSpeedScore(transcriptMetrics(turns.slice(0, 4)))).toBeNull();
  });
});

describe("persistence plan", () => {
  const metrics = transcriptMetrics(turns);

  it("creates new mistakes once, reviews only errors/unnatural, and records assessments", () => {
    const plan = planPersistence(analysis, metrics, { mistakes: [], vocabulary: [], memory: [] });
    expect(plan.mistakeInserts.map((m) => [m.pattern_key, m.schedule])).toEqual([["agree_as_verb", true], ["quick_dip", false]]);
    expect(plan.vocabularyInserts.map((v) => [v.expression, v.active_use_count])).toEqual([["take a dip", 0], ["Hit the Beach", 1]]);
    expect(plan.assessments.map((a) => a.skill)).toEqual(["speaking_fluency", "grammar_accuracy", "naturalness", "vocabulary_activation", "response_speed"]);
    expect(plan.assessments.every((a) => a.confidence === "low")).toBe(true); // short conversation
    expect(plan.assessments[1].score).toBe(61.3);
    expect(plan.memoryUpserts[0]).toMatchObject({ memory_type: "preference", key: "likes_beaches", weight: 1 });
  });

  it("increments recurring mistakes, avoids duplicate vocabulary, and remembers recurrences", () => {
    const plan = planPersistence(analysis, metrics, {
      mistakes: [{ id: "m1", pattern_key: "agree_as_verb", occurrences: 2 }],
      vocabulary: [{ id: "v1", expression: "hit the beach", active_use_count: 1 }],
      memory: [{ id: "mem1", memory_type: "preference", key: "likes_beaches", weight: 2 }],
    });
    expect(plan.mistakeUpdates).toEqual([{ id: "m1", occurrences: 3 }]);
    expect(plan.mistakeInserts.map((m) => m.pattern_key)).toEqual(["quick_dip"]);
    expect(plan.vocabularyInserts.map((v) => v.expression)).toEqual(["take a dip"]);
    expect(plan.vocabularyActiveUse).toEqual([{ id: "v1", active_use_count: 2 }]);
    expect(plan.memoryUpserts).toContainEqual(expect.objectContaining({ existingId: "mem1", weight: 3 }));
    expect(plan.memoryUpserts).toContainEqual(expect.objectContaining({ memory_type: "recurring_mistake", key: "agree_as_verb", weight: 3 }));
  });
});

describe("analysis prompt and schema", () => {
  it("includes measured facts, recurring mistakes and the Persian policy", () => {
    const p = buildAnalysisPrompt({
      level: "B2", targetLevel: "C1", persianSupportLevel: 0, topicCategory: "Storytelling",
      knownRecurringMistakes: ["agree_as_verb: 'I am agree' → 'I agree'"], metrics: transcriptMetrics(turns), turns,
    });
    expect(p).toContain("Persian support is OFF");
    expect(p).toContain("agree_as_verb");
    expect(p).toContain('"really nice" ×4');
    expect(p).toContain("LEARNER: Yes I am agree");
  });

  it("converts to Gemini's supported JSON-schema subset", () => {
    const js = toGeminiJsonSchema(z.toJSONSchema(sessionAnalysisSchema)) as Record<string, unknown>;
    const text = JSON.stringify(js);
    expect(text).not.toContain("$schema");
    expect(text).toContain('"required"');
    expect((js.properties as Record<string, unknown>).mistakes).toBeTruthy();
    // Every key used anywhere is in the documented subset (or is a property name).
    const allowed = new Set(["$id", "$defs", "$ref", "$anchor", "type", "format", "title", "description", "enum", "items", "prefixItems", "minItems", "maxItems", "minimum", "maximum", "anyOf", "oneOf", "properties", "additionalProperties", "required"]);
    const walk = (node: unknown): void => {
      if (Array.isArray(node)) return node.forEach(walk);
      if (!node || typeof node !== "object") return;
      for (const [k, v] of Object.entries(node)) {
        if (k === "properties") Object.values(v as object).forEach(walk);
        else {
          expect(allowed.has(k), k).toBe(true);
          walk(v);
        }
      }
    };
    walk(js);
  });

  it("validates a well-formed analysis", () => {
    expect(sessionAnalysisSchema.safeParse(analysis).success).toBe(true);
    expect(sessionAnalysisSchema.safeParse({ ...analysis, mistakes: [{ ...analysis.mistakes[0], severity: "bad" }] }).success).toBe(false);
  });
});

import { overused } from "@/components/feedback/feedback-report";
describe("overused phrases", () => {
  it("merges measured and AI-noted repeats without duplicates", () => {
    expect(overused(["Really nice", "basically", "basically"], [{ phrase: "really nice", count: 3 }])).toEqual(["really nice ×3", "basically"]);
  });
});
