import { z } from "zod";

/**
 * Structured output for the post-conversation analysis. Every field is required (nullable where optional)
 * so the same schema works with OpenAI Structured Outputs (strict) and Gemini's JSON-schema mode.
 */

const score = z.object({
  score: z.number().min(0).max(100).describe("0-100 for this conversation only"),
  rationale: z.string().describe("One sentence citing concrete evidence from the transcript"),
});

export const MISTAKE_CATEGORIES = ["grammar", "vocabulary", "unnatural_phrasing", "style", "discourse"] as const;
export const MISTAKE_SEVERITIES = ["error", "unnatural", "optional", "acceptable_informal"] as const;
export const VOCAB_KINDS = ["expression", "phrasal_verb", "idiom", "collocation", "slang", "reaction", "sentence_pattern"] as const;

export const mistakeSchema = z.object({
  original: z.string().describe("The learner's exact words from the transcript"),
  corrected: z.string().describe("Minimal correction that fixes the problem"),
  natural_alternative: z.string().describe("How an educated American would naturally say it in this context"),
  explanation: z.string().describe("Short, clear English explanation of why"),
  explanation_fa: z.string().nullable().describe("Short Persian explanation, or null if Persian support is off"),
  category: z.enum(MISTAKE_CATEGORIES),
  severity: z
    .enum(MISTAKE_SEVERITIES)
    .describe("error = actual grammatical/lexical error; unnatural = correct but not idiomatic; optional = stylistic upgrade; acceptable_informal = fine in casual speech"),
  pattern_key: z
    .string()
    .describe("Stable snake_case id of the underlying pattern, e.g. 'present_perfect_for_duration', 'agree_as_verb', 'article_before_countable'"),
  practice_exercise: z.string().describe("One short exercise the learner can do right now (e.g. say 3 sentences using X)"),
});

export const expressionSchema = z.object({
  expression: z.string().describe("Natural American expression worth learning, in base form"),
  kind: z.enum(VOCAB_KINDS),
  meaning: z.string(),
  meaning_fa: z.string().nullable(),
  example: z.string().describe("Example sentence tied to what the learner talked about"),
  register: z.enum(["formal", "neutral", "informal", "slang"]),
  difficulty: z.enum(["B1", "B2", "C1", "C2"]),
  used_by_learner: z.boolean().describe("True only if the learner actually used it correctly in this transcript"),
});

export const memorySchema = z.object({
  type: z.enum(["recurring_mistake", "weak_vocab_area", "preference", "recent_topic", "assessment_note"]),
  key: z.string().describe("Stable snake_case key so repeated observations merge"),
  content: z.string().describe("One concise sentence the coach should remember next time"),
});

export const sessionAnalysisSchema = z.object({
  summary: z.string().describe("2-3 sentences: what the conversation was about and how the learner did overall"),
  practiced: z.array(z.string()).max(6).describe("Topics and skills practiced"),
  scores: z.object({
    fluency: score,
    grammar_accuracy: score,
    vocabulary_range: score,
    naturalness: score,
    coherence: score,
    elaboration: score,
  }),
  sentence_complexity: z.enum(["simple", "mixed", "complex"]),
  mistakes: z.array(mistakeSchema).max(8).describe("Most important first; recurring and meaningful ones prioritized"),
  expressions: z.array(expressionSchema).max(5).describe("3-5 useful expressions for this learner"),
  repetitive_expressions: z.array(z.string()).max(5).describe("Words/phrases the learner overused"),
  strengths: z.array(z.string()).max(4),
  weak_areas: z.array(z.string()).max(4),
  memory: z.array(memorySchema).max(5),
  tomorrow_topic: z.string().describe("A specific, engaging topic suggestion for next time"),
  coach_note: z.string().describe("A warm, honest one-line message from Alex to the learner"),
});

export type SessionAnalysis = z.infer<typeof sessionAnalysisSchema>;
export type AnalysisMistake = z.infer<typeof mistakeSchema>;
export type AnalysisExpression = z.infer<typeof expressionSchema>;
