/**
 * Word-level comparison between the target sentence and what speech recognition heard.
 * This measures intelligibility (was each word understood?), not phonemes.
 */

const CONTRACTIONS: Record<string, string> = {
  gonna: "going to", wanna: "want to", gotta: "got to", "i'm": "i am", "it's": "it is", "that's": "that is", "i've": "i have",
  "i'll": "i will", "i'd": "i would", "can't": "can not", "cannot": "can not", "didn't": "did not", "don't": "do not", "he'll": "he will",
  "we'll": "we will", "you're": "you are", "they're": "they are", "what's": "what is", "let's": "let us",
};

export function normalizeWords(text: string): string[] {
  const base = text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z0-9' ]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  return base.flatMap((w) => (CONTRACTIONS[w] ?? w).split(" "));
}

export type WordResult = { word: string; status: "ok" | "missed" | "changed"; heard?: string };

/** LCS alignment of target vs heard words (after normalizing contractions/reductions both ways). */
export function compareAttempt(target: string, heard: string) {
  const displayWords = target.split(/\s+/).filter(Boolean);
  const t = normalizeWords(target);
  const h = normalizeWords(heard);

  const dp: number[][] = Array.from({ length: t.length + 1 }, () => new Array(h.length + 1).fill(0));
  for (let i = t.length - 1; i >= 0; i--) {
    for (let j = h.length - 1; j >= 0; j--) {
      dp[i][j] = t[i] === h[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  // Backtrack the LCS to get matched (target, heard) index pairs.
  const pairs: [number, number][] = [];
  for (let i = 0, j = 0; i < t.length && j < h.length; ) {
    if (t[i] === h[j]) {
      pairs.push([i, j]);
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  pairs.push([t.length, h.length]); // sentinel

  // Between matches, unmatched target words pair up with unmatched heard words as substitutions.
  const status: WordResult[] = [];
  let ti = 0;
  let hj = 0;
  for (const [mi, mj] of pairs) {
    const heardGap = h.slice(hj, mj);
    for (let k = 0; ti < mi; k++, ti++) {
      status.push(k < heardGap.length ? { word: t[ti], status: "changed", heard: heardGap[k] } : { word: t[ti], status: "missed" });
    }
    if (mi < t.length) status.push({ word: t[mi], status: "ok" });
    ti = mi + 1;
    hj = mj + 1;
  }
  const ok = status.filter((s) => s.status === "ok").length;
  return {
    words: status,
    displayWords,
    matchRatio: t.length ? Math.round((ok / t.length) * 1000) / 1000 : 0,
    problemWords: [...new Set(status.filter((s) => s.status !== "ok").map((s) => s.word))],
  };
}

/** Plain-language feedback tied to the feature and to the words recognition didn't catch. */
export function attemptFeedback(result: ReturnType<typeof compareAttempt>, focus: string[], featureTip: string) {
  const focusWords = new Set(focus.flatMap((f) => normalizeWords(f)));
  const missedFocus = result.problemWords.filter((w) => focusWords.has(w));
  const lines: string[] = [];
  if (result.matchRatio >= 0.95) lines.push("Every word was understood clearly. Now match the rhythm and melody of the reference.");
  else if (result.matchRatio >= 0.8) lines.push("Mostly clear. A few words weren't recognized as intended.");
  else lines.push("Several words weren't recognized. Slow down, then build back up to natural speed.");
  if (missedFocus.length) lines.push(`Focus words to rework: ${missedFocus.join(", ")}. ${featureTip}`);
  else if (result.problemWords.length) lines.push(`Check: ${result.problemWords.slice(0, 5).join(", ")}.`);
  return { lines, missedFocus };
}
