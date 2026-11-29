import { z } from "zod";

export const LEVELS = [
  { level: 1, label: "Clear conversation", rate: 0.9, brief: "Two speakers, clear everyday American English, standard sentences, minimal slang." },
  { level: 2, label: "Natural speed", rate: 1.0, brief: "Two speakers at natural conversational pace, common phrasal verbs and contractions." },
  { level: 3, label: "Fast & informal", rate: 1.15, brief: "Two friends talking fast and casually: reductions written as spoken (gonna, wanna, kinda, lemme, y'know), slang, fillers, interruptions." },
  { level: 4, label: "Multiple speakers", rate: 1.1, brief: "Three speakers with overlapping topics, quick turn-taking, side comments and references to earlier points." },
  { level: 5, label: "Interview · podcast · debate · humor", rate: 1.15, brief: "A podcast-style interview or friendly debate with irony, humor, idioms and implied meaning that must be inferred." },
] as const;

export type Level = 1 | 2 | 3 | 4 | 5;

export const exerciseSchema = z.object({
  title: z.string(),
  scenario: z.string().describe("One sentence of context shown before listening"),
  speakers: z.array(z.object({ name: z.string(), description: z.string() })).min(2).max(3),
  lines: z.array(z.object({ speaker: z.string().describe("Must equal one of speakers[].name"), text: z.string() })).min(8).max(30),
  questions: z
    .array(
      z.object({
        question: z.string(),
        options: z.array(z.string()).length(4),
        answer_index: z.number().int().min(0).max(3),
        type: z.enum(["gist", "detail", "inference", "expression"]),
        line_index: z.number().int().min(0).describe("Index in lines[] where the answer is heard"),
      }),
    )
    .min(4)
    .max(6),
  vocabulary: z
    .array(z.object({ expression: z.string(), meaning: z.string() }))
    .max(6)
    .describe("Useful expressions that appear verbatim in the dialogue"),
});

export type ListeningExercise = z.infer<typeof exerciseSchema>;

export const LISTENING_SYSTEM = `You write original listening-practice dialogues in natural General American English for an advanced learner (native Persian, B2 → C1/C2).
Write it as people actually speak (not textbook English): contractions, discourse markers, reactions, follow-ups. Everything is fictional and original: no real people, brands, song lyrics or quotes. Keep it advertiser-friendly.
Questions must be answerable ONLY by listening to the dialogue, test real comprehension (gist, specific detail, inference of attitude/implied meaning, meaning of an expression in context), have one clearly correct option, and plausible distractors. Use line_index to point at the line where the answer is heard.`;

export function buildListeningPrompt(level: Level, avoidTopics: string[]) {
  const l = LEVELS[level - 1];
  return [
    `Level ${level} (${l.label}): ${l.brief}`,
    `Length: ${level <= 2 ? "12-16" : "14-20"} lines, about ${level <= 2 ? "1-1.5" : "1.5-2"} minutes when spoken. Keep lines short and natural.`,
    "Write 4-5 questions mixing gist, detail, inference and expression types.",
    avoidTopics.length ? `Avoid these recently used topics: ${avoidTopics.join("; ")}.` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** Ensure speaker names line up and indices are in range (defensive against model drift). */
export function sanitizeExercise(ex: ListeningExercise): ListeningExercise {
  const names = ex.speakers.map((s) => s.name);
  const lines = ex.lines.map((l) => ({ ...l, speaker: names.includes(l.speaker) ? l.speaker : names[0] }));
  const questions = ex.questions.map((q) => ({ ...q, line_index: Math.min(Math.max(0, q.line_index), lines.length - 1) }));
  return { ...ex, lines, questions };
}

export type MissType = "vocabulary" | "connected_speech" | "speed" | "other";

/** Score answers against the stored key; misses carry the learner's own diagnosis of why. */
export function scoreListening(
  questions: ListeningExercise["questions"],
  answers: (number | null)[],
  reasons: (MissType | null)[],
) {
  const results = questions.map((q, i) => ({ correct: answers[i] === q.answer_index, type: q.type, line_index: q.line_index, reason: reasons[i] ?? null }));
  const correct = results.filter((r) => r.correct).length;
  const misses = results
    .filter((r) => !r.correct)
    .map((r) => ({ question_type: r.type, line_index: r.line_index, type: (r.reason ?? "other") as MissType }));
  const byType = misses.reduce<Record<string, number>>((acc, m) => ({ ...acc, [m.type]: (acc[m.type] ?? 0) + 1 }), {});
  const main = Object.entries(byType).sort((a, b) => b[1] - a[1])[0]?.[0] as MissType | undefined;
  return { score: Math.round((correct / questions.length) * 1000) / 10, correct, total: questions.length, misses, mainDifficulty: main ?? null };
}
