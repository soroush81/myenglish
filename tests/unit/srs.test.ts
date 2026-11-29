import { describe, expect, it } from "vitest";
import { masteryFor, reviewPriority, scheduleReview, type SrsState } from "@/lib/learning/srs";

const fresh: SrsState = { ease_factor: 2.5, interval_days: 0, repetitions: 0, lapses: 0 };
const now = new Date("2026-11-29T12:00:00Z");

describe("scheduleReview", () => {
  it("grows intervals with good recall", () => {
    const a = scheduleReview(fresh, 4, now);
    expect([a.interval_days, a.repetitions, a.ease_factor]).toEqual([1, 1, 2.5]);
    const b = scheduleReview(a, 4, now);
    expect(b.interval_days).toBe(6);
    const c = scheduleReview(b, 4, now);
    expect(c.interval_days).toBe(15);
    expect(c.due_at).toBe("2026-12-14T12:00:00.000Z");
  });

  it("rewards easy and penalizes hard", () => {
    const easy = scheduleReview(fresh, 5, now);
    expect(easy.interval_days).toBe(3);
    expect(easy.ease_factor).toBe(2.6);
    const hard = scheduleReview({ ...fresh, repetitions: 2, interval_days: 6 }, 3, now);
    expect(hard.ease_factor).toBe(2.36);
    expect(hard.interval_days).toBe(13);
  });

  it("resets on failure, counts the lapse, and brings it back in 10 minutes", () => {
    const r = scheduleReview({ ease_factor: 2.5, interval_days: 15, repetitions: 3, lapses: 0 }, 1, now);
    expect(r).toMatchObject({ interval_days: 0, repetitions: 0, lapses: 1, ease_factor: 2.3 });
    expect(r.due_at).toBe("2026-11-29T12:10:00.000Z");
  });

  it("keeps the ease within bounds", () => {
    let s: SrsState = fresh;
    for (let i = 0; i < 20; i++) s = scheduleReview(s, 1, now);
    expect(s.ease_factor).toBe(1.3);
    for (let i = 0; i < 30; i++) s = scheduleReview(s, 5, now);
    expect(s.ease_factor).toBe(3);
    expect(s.interval_days).toBeLessThanOrEqual(365);
  });
});

describe("mastery and priority", () => {
  it("derives mastery from the schedule", () => {
    expect(masteryFor({ repetitions: 0, interval_days: 1 })).toBe("new");
    expect(masteryFor({ repetitions: 1, interval_days: 1 })).toBe("learning");
    expect(masteryFor({ repetitions: 2, interval_days: 6 })).toBe("reviewing");
    expect(masteryFor({ repetitions: 4, interval_days: 30 })).toBe("mastered");
  });

  it("prioritizes items the learner keeps failing", () => {
    const t = Date.parse("2026-11-29T12:00:00Z");
    const due = "2026-11-29T00:00:00Z";
    const plain = reviewPriority({ due_at: due, lapses: 0 }, t);
    const failing = reviewPriority({ due_at: due, lapses: 2, failed_use_count: 1 }, t);
    const recurring = reviewPriority({ due_at: due, lapses: 0, occurrences: 4 }, t);
    expect(failing).toBeGreaterThan(recurring);
    expect(recurring).toBeGreaterThan(plain);
  });
});
