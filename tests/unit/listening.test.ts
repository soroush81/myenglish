import { describe, expect, it } from "vitest";
import { buildListeningPrompt, exerciseSchema, LEVELS, sanitizeExercise, scoreListening, type ListeningExercise } from "@/lib/listening/exercise";

const q = (answer_index: number, line_index = 0) => ({ question: "q", options: ["a", "b", "c", "d"], answer_index, type: "detail" as const, line_index });

describe("listening exercises", () => {
  it("defines 5 levels with increasing difficulty", () => {
    expect(LEVELS.map((l) => l.level)).toEqual([1, 2, 3, 4, 5]);
    expect(buildListeningPrompt(3, ["Coffee chat"])).toContain("Avoid these recently used topics: Coffee chat");
    expect(buildListeningPrompt(1, [])).toContain("12-16 lines");
  });

  it("scores against the key and summarizes the learner's own diagnosis", () => {
    const r = scoreListening([q(0), q(1), q(2), q(3)], [0, 2, 2, 0], [null, "connected_speech", null, "connected_speech"]);
    expect(r).toMatchObject({ correct: 2, total: 4, score: 50, mainDifficulty: "connected_speech" });
    expect(r.misses).toHaveLength(2);
    expect(scoreListening([q(0)], [0], [null]).mainDifficulty).toBeNull();
    expect(scoreListening([q(0)], [null], [null]).misses[0].type).toBe("other");
  });

  it("repairs speaker names and out-of-range line references", () => {
    const ex: ListeningExercise = {
      title: "t", scenario: "s", speakers: [{ name: "Maya", description: "x" }, { name: "Jordan", description: "y" }],
      lines: [{ speaker: "Maya", text: "Hi" }, { speaker: "Narrator", text: "Hey" }], questions: [q(1, 9)], vocabulary: [],
    };
    const s = sanitizeExercise(ex);
    expect(s.lines[1].speaker).toBe("Maya");
    expect(s.questions[0].line_index).toBe(1);
  });

  it("schema rejects questions without exactly 4 options", () => {
    const bad = { title: "t", scenario: "s", speakers: [{ name: "A", description: "" }, { name: "B", description: "" }], lines: Array(8).fill({ speaker: "A", text: "x" }), questions: Array(4).fill({ ...q(0), options: ["a", "b"] }), vocabulary: [] };
    expect(exerciseSchema.safeParse(bad).success).toBe(false);
  });
});

import { readJson } from "@/lib/http";
describe("readJson", () => {
  it("turns non-JSON platform errors into clear messages", async () => {
    const r = await readJson(new Response("An error occurred with your deployment\n\nFUNCTION_INVOCATION_TIMEOUT", { status: 504 }));
    expect(r).toMatchObject({ ok: false, body: null, message: "That took too long and timed out. Please try again." });
    const api = await readJson(new Response(JSON.stringify({ error: { message: "Quota" } }), { status: 429 }));
    expect(api.message).toBe("Quota");
    expect((await readJson(new Response("{\"id\":1}", { status: 200 }))).ok).toBe(true);
  });
});
