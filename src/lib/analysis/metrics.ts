/**
 * Measured (non-AI) metrics computed directly from the transcript. These are facts about what was said,
 * shown alongside, and kept separate from, the AI's judgments.
 * Note: speech-to-text often drops filler words, so filler counts are a lower bound.
 */

export type MetricTurn = { speaker: "user" | "coach"; text: string; response_latency_ms: number | null };

const FILLERS = ["um", "uh", "erm", "hmm", "like", "you know", "i mean", "kind of", "sort of", "basically", "actually"];

const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}'\s-]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);

export function transcriptMetrics(turns: MetricTurn[]) {
  const user = turns.filter((t) => t.speaker === "user");
  const coach = turns.filter((t) => t.speaker === "coach");
  const userWords = user.flatMap((t) => words(t.text));
  const coachWordCount = coach.reduce((n, t) => n + words(t.text).length, 0);
  const unique = new Set(userWords);

  const latencies = user.map((t) => t.response_latency_ms).filter((v): v is number => v !== null && v >= 0);
  const sorted = [...latencies].sort((a, b) => a - b);
  const median = sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)] : null;

  const joined = ` ${userWords.join(" ")} `;
  const fillers: Record<string, number> = {};
  for (const f of FILLERS) {
    const n = joined.split(` ${f} `).length - 1;
    if (n > 0) fillers[f] = n;
  }

  // Repeated 2-3 word phrases (excluding very common function-word pairs) as an overuse signal.
  const STOP = new Set(["i", "a", "the", "and", "to", "of", "it", "is", "in", "that", "you", "was", "for", "on", "my", "so", "but", "be", "with", "at", "this", "are", "it's", "i'm"]);
  const grams = new Map<string, number>();
  for (const t of user) {
    const w = words(t.text);
    for (let n = 2; n <= 3; n++) {
      for (let i = 0; i + n <= w.length; i++) {
        const g = w.slice(i, i + n);
        if (g.every((x) => STOP.has(x))) continue;
        const k = g.join(" ");
        grams.set(k, (grams.get(k) ?? 0) + 1);
      }
    }
  }
  const repeatedPhrases = [...grams.entries()]
    .filter(([, c]) => c >= 3)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([phrase, count]) => ({ phrase, count }));

  return {
    userTurns: user.length,
    userWords: userWords.length,
    coachWords: coachWordCount,
    talkShare: userWords.length + coachWordCount > 0 ? round2(userWords.length / (userWords.length + coachWordCount)) : null,
    avgWordsPerTurn: user.length ? round1(userWords.length / user.length) : null,
    longestTurnWords: user.reduce((m, t) => Math.max(m, words(t.text).length), 0),
    /** Unique words / total words over the first 200 words (keeps it comparable across session lengths). */
    lexicalVariety: userWords.length >= 30 ? round2(new Set(userWords.slice(0, 200)).size / Math.min(200, userWords.length)) : null,
    uniqueWords: unique.size,
    medianResponseLatencyMs: median,
    latencySamples: latencies.length,
    fillers,
    repeatedPhrases,
  };
}

export type TranscriptMetrics = ReturnType<typeof transcriptMetrics>;

/** Minimum learner output for a meaningful analysis. Below this we say so instead of guessing. */
export function hasEnoughSpeech(m: TranscriptMetrics) {
  return m.userTurns >= 3 && m.userWords >= 40;
}

/**
 * Response-speed score from measured latency (approximate: transcript timing, not audio timing).
 * ≤ 700 ms → 100, ≥ 5 s → 10, linear in between. Requires at least 3 samples.
 */
export function responseSpeedScore(m: TranscriptMetrics): number | null {
  if (m.medianResponseLatencyMs === null || m.latencySamples < 3) return null;
  const ms = m.medianResponseLatencyMs;
  if (ms <= 700) return 100;
  if (ms >= 5000) return 10;
  return Math.round(100 - ((ms - 700) / 4300) * 90);
}

function round1(n: number) {
  return Math.round(n * 10) / 10;
}
function round2(n: number) {
  return Math.round(n * 100) / 100;
}
