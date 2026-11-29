import { describe, expect, it } from "vitest";
import {
  applySegment,
  emptyModel,
  finalizeOpenTurns,
  historyForReconnect,
  reconnectDelayMs,
  transcriptStats,
  unsavedTurns,
} from "@/lib/voice/conversation-model";
import type { TranscriptSegment } from "@/lib/voice/engine";

const seg = (id: string, speaker: "user" | "coach", text: string, final: boolean, startMs = 0, endMs = startMs + 500): TranscriptSegment => ({
  id, speaker, text, final, startMs, endMs,
});

describe("conversation model", () => {
  it("updates a live segment in place and assigns an index only when final", () => {
    let m = applySegment(emptyModel, 0, 0, seg("a", "coach", "Hey", false));
    m = applySegment(m, 0, 0, seg("a", "coach", "Hey there, how", false));
    expect(m.turns).toHaveLength(1);
    expect(m.turns[0].index).toBeNull();
    m = applySegment(m, 0, 0, seg("a", "coach", "Hey there, how are you?", true));
    expect(m.turns[0]).toMatchObject({ text: "Hey there, how are you?", final: true, index: 0 });
    // A final turn never changes again.
    expect(applySegment(m, 0, 0, seg("a", "coach", "changed", true))).toBe(m);
  });

  it("numbers turns in finalization order and keeps reconnect epochs separate", () => {
    let m = applySegment(emptyModel, 0, 0, seg("1", "coach", "Question?", true, 0, 1000));
    m = applySegment(m, 0, 0, seg("2", "user", "Answer.", true, 1500, 3000));
    // After reconnect, provider IDs and timeline restart; epoch + offset keep them distinct and monotonic.
    m = applySegment(m, 1, 60_000, seg("1", "coach", "Welcome back.", true, 0, 800));
    expect(m.turns.map((t) => [t.key, t.index, t.startMs])).toEqual([
      ["0:1", 0, 0],
      ["0:2", 1, 1500],
      ["1:1", 2, 60_000],
    ]);
  });

  it("drops empty final segments", () => {
    let m = applySegment(emptyModel, 0, 0, seg("x", "user", "mm", false));
    m = applySegment(m, 0, 0, seg("x", "user", "  ", true));
    expect(m.turns).toHaveLength(0);
    expect(m.nextIndex).toBe(0);
  });

  it("returns only unsaved final turns in order", () => {
    let m = applySegment(emptyModel, 0, 0, seg("1", "coach", "A", true));
    m = applySegment(m, 0, 0, seg("2", "user", "B", true));
    m = applySegment(m, 0, 0, seg("3", "coach", "C", false));
    expect(unsavedTurns(m, new Set(["0:1"])).map((t) => t.text)).toEqual(["B"]);
  });

  it("builds reconnect history and transcript stats", () => {
    let m = applySegment(emptyModel, 0, 0, seg("1", "coach", "What did you do this weekend?", true));
    m = applySegment(m, 0, 0, seg("2", "user", "I went hiking with my friends near the coast", true));
    m = applySegment(m, 0, 0, seg("3", "coach", "Nice", false));
    expect(historyForReconnect(m)).toEqual([
      { speaker: "coach", text: "What did you do this weekend?" },
      { speaker: "user", text: "I went hiking with my friends near the coast" },
    ]);
    const s = transcriptStats(m);
    expect(s).toMatchObject({ turns: 2, userTurns: 1, userWords: 9, coachWords: 6 });
    expect(s.userShare).toBeCloseTo(0.6);
  });

  it("backs off between reconnect attempts", () => {
    expect([0, 1, 2, 3].map(reconnectDelayMs)).toEqual([1000, 2000, 4000, 4000]);
  });

  it("finalizes open turns after a dropped connection", () => {
    let m = applySegment(emptyModel, 0, 0, seg("1", "coach", "Done.", true));
    m = applySegment(m, 0, 0, seg("2", "coach", "Half a sent", false));
    m = applySegment(m, 0, 0, seg("3", "user", "", false));
    const f = finalizeOpenTurns(m);
    expect(f.turns.map((t) => [t.text, t.final, t.index])).toEqual([["Done.", true, 0], ["Half a sent", true, 1]]);
    expect(finalizeOpenTurns(f)).toBe(f);
  });
});
