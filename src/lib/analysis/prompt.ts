import type { TranscriptMetrics } from "./metrics";

export type AnalysisContext = {
  level: string;
  targetLevel: string;
  persianSupportLevel: number;
  topicCategory: string | null;
  knownRecurringMistakes: string[];
  metrics: TranscriptMetrics;
  turns: { speaker: "user" | "coach"; text: string }[];
};

export const ANALYSIS_SYSTEM_PROMPT = `You are an expert applied linguist and American English speaking coach. You analyze one conversation between a learner (native Persian speaker, B2 → C1/C2, target accent General American) and their conversation partner "Alex".

Your job: honest, specific, measurable feedback that helps this learner sound more fluent and natural. Be concise and actionable.

Rules:
- Analyze ONLY the learner's turns. Alex's turns are context.
- The transcript is automatic speech-to-text. Do NOT flag punctuation, capitalization, spelling, or likely transcription glitches (homophones, cut-off words) as mistakes. If unsure whether something is an error or a transcription artifact, leave it out.
- Do NOT assess pronunciation; there is no audio here.
- Distinguish carefully: "error" (actually wrong), "unnatural" (grammatical but not what an American would say), "optional" (a stylistic upgrade), "acceptable_informal" (fine in casual speech; include only if instructive). Never "correct" valid British/other-dialect usage or normal informal speech as an error.
- Prioritize recurring and meaningful mistakes over one-off slips. At most 8, most important first. If the learner made few mistakes, list few; never invent mistakes.
- "original" must quote the learner's words exactly as they appear in the transcript.
- Scores (0-100) describe this conversation only, using the CEFR speaking descriptors as the reference: ~50 = solid B2, ~70 = solid C1, ~90 = C2/near-native. Base every score on evidence; if there is too little evidence for a dimension, score conservatively and say so in the rationale.
- Expressions: 3-5 natural American expressions, collocations or phrasal verbs that the learner could have used in THIS conversation, at B2-C2 level. No beginner vocabulary.
- Memory: only durable observations that should shape future sessions (recurring patterns, weak areas, stated preferences, interests).
- Be warm but honest. No flattery, no generic advice.`;

const PERSIAN_RULE: Record<number, string> = {
  0: "Persian support is OFF: set explanation_fa and meaning_fa to null.",
  1: "Persian support is minimal: give explanation_fa only for genuinely hard grammar points (otherwise null); meaning_fa only for idioms.",
  2: "Give a short Persian explanation (explanation_fa) for each mistake, and meaning_fa for each expression.",
  3: "Give a clear Persian explanation (explanation_fa) for each mistake, and meaning_fa for each expression.",
};

export function buildAnalysisPrompt(ctx: AnalysisContext): string {
  const transcript = ctx.turns.map((t) => `${t.speaker === "user" ? "LEARNER" : "ALEX"}: ${t.text}`).join("\n");
  const m = ctx.metrics;
  return [
    `Learner profile: level ${ctx.level}, target ${ctx.targetLevel}. Conversation type: ${ctx.topicCategory ?? "free conversation"}.`,
    PERSIAN_RULE[ctx.persianSupportLevel] ?? PERSIAN_RULE[2],
    ctx.knownRecurringMistakes.length
      ? `Previously recorded recurring mistakes (check whether they appear again; reuse the same pattern_key when they do):\n${ctx.knownRecurringMistakes.map((k) => `- ${k}`).join("\n")}`
      : "No previously recorded mistakes.",
    `Measured facts (computed, not estimated): learner turns ${m.userTurns}, learner words ${m.userWords}, average words per turn ${m.avgWordsPerTurn ?? "n/a"}, longest turn ${m.longestTurnWords} words, learner share of talk ${m.talkShare === null ? "n/a" : `${Math.round(m.talkShare * 100)}%`}, lexical variety ${m.lexicalVariety ?? "n/a"}${m.repeatedPhrases.length ? `, repeated phrases: ${m.repeatedPhrases.map((r) => `"${r.phrase}" ×${r.count}`).join(", ")}` : ""}.`,
    `TRANSCRIPT:\n${transcript}`,
  ].join("\n\n");
}
