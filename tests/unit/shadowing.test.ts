import { describe, expect, it } from "vitest";
import { attemptFeedback, compareAttempt, normalizeWords } from "@/lib/shadowing/compare";
import { FEATURES, SENTENCES, sentencesFor } from "@/lib/shadowing/sentences";

describe("shadowing sentences", () => {
  it("cover every feature with focus words that appear in the sentence", () => {
    for (const f of FEATURES) expect(sentencesFor(f.id).length).toBeGreaterThanOrEqual(4);
    for (const s of SENTENCES) {
      const words = normalizeWords(s.text).join(" ");
      for (const f of s.focus) expect(words, `${s.id}: ${f}`).toContain(normalizeWords(f).join(" "));
    }
    expect(new Set(SENTENCES.map((s) => s.id)).size).toBe(SENTENCES.length);
  });
});

describe("compareAttempt", () => {
  it("scores a perfect attempt, tolerating case, punctuation and reductions", () => {
    const r = compareAttempt("I'm gonna grab something to eat, do you wanna come?", "i am going to grab something to eat do you want to come");
    expect(r.matchRatio).toBe(1);
    expect(r.problemWords).toEqual([]);
  });

  it("finds changed and missed words", () => {
    const r = compareAttempt("I think those three things are worth the money.", "I sink those tree things are the money");
    expect(r.words.filter((w) => w.status === "changed").map((w) => [w.word, w.heard])).toEqual([["think", "sink"], ["three", "tree"]]);
    expect(r.words.find((w) => w.word === "worth")?.status).toBe("missed");
    expect(r.matchRatio).toBeCloseTo(6 / 9, 2);
  });

  it("ignores extra words and handles empty input", () => {
    expect(compareAttempt("Hold on.", "um hold on please").matchRatio).toBe(1);
    expect(compareAttempt("Hold on.", "").matchRatio).toBe(0);
  });

  it("gives feature-specific feedback on missed focus words", () => {
    const r = compareAttempt("I think those three things are worth the money.", "I sink those tree things are worth the money");
    const f = attemptFeedback(r, ["think", "three", "worth"], "Tongue between teeth.");
    expect(f.missedFocus).toEqual(["think", "three"]);
    expect(f.lines.join(" ")).toContain("Tongue between teeth.");
  });
});
