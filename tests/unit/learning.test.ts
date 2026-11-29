import { describe, expect, it } from "vitest";
import { addDays, blockProgress, DAILY_BLOCKS, DAILY_TOTAL_MINUTES, localDate, nextBlock } from "@/lib/learning/curriculum";
import { computeStreak, skillProgress, STREAK_MIN_SECONDS } from "@/lib/learning/stats";

describe("curriculum", () => {
  it("is exactly 60 minutes in the required split", () => {
    expect(DAILY_TOTAL_MINUTES).toBe(60);
    expect(DAILY_BLOCKS.map((b) => [b.activity, b.minutes])).toEqual([
      ["speaking", 20], ["listening", 15], ["shadowing", 10], ["expressions", 10], ["recall", 5],
    ]);
  });

  it("only completes a block when real time reaches the plan", () => {
    const p = blockProgress({ speaking: 20 * 60 - 1, listening: 15 * 60 });
    expect(p[0].complete).toBe(false);
    expect(p[1].complete).toBe(true);
    expect(nextBlock(p)?.activity).toBe("speaking");
    expect(blockProgress({}).every((b) => b.doneSeconds === 0 && !b.complete)).toBe(true);
  });

  it("returns null next block when everything is done", () => {
    const all = Object.fromEntries(DAILY_BLOCKS.map((b) => [b.activity, b.minutes * 60]));
    expect(nextBlock(blockProgress(all))).toBeNull();
  });

  it("computes the local date in the learner's timezone", () => {
    const now = new Date("2026-11-29T23:30:00Z");
    expect(localDate("UTC", now)).toBe("2026-11-29");
    expect(localDate("Asia/Tehran", now)).toBe("2026-11-30");
    expect(localDate("America/Los_Angeles", now)).toBe("2026-11-29");
    expect(localDate("Not/AZone", now)).toBe("2026-11-29");
  });

  it("does calendar arithmetic across month boundaries", () => {
    expect(addDays("2026-11-30", 1)).toBe("2026-12-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });
});

describe("streak", () => {
  const ok = STREAK_MIN_SECONDS;
  it("counts consecutive qualifying days and tolerates an unfinished today", () => {
    const days = [
      { date: "2026-11-26", totalSeconds: ok },
      { date: "2026-11-27", totalSeconds: ok + 100 },
      { date: "2026-11-28", totalSeconds: 3600 },
      { date: "2026-11-29", totalSeconds: 60 },
    ];
    const s = computeStreak(days, "2026-11-29");
    expect(s.current).toBe(3);
    expect(s.todayCounts).toBe(false);
    expect(s.week).toHaveLength(7);
    expect(s.week[6]).toEqual({ date: "2026-11-29", totalSeconds: 60, counts: false });
  });

  it("breaks on a missed day", () => {
    const s = computeStreak([{ date: "2026-11-29", totalSeconds: ok }, { date: "2026-11-27", totalSeconds: ok }], "2026-11-29");
    expect(s.current).toBe(1);
  });

  it("is zero with no data", () => {
    expect(computeStreak([], "2026-11-29").current).toBe(0);
  });
});

describe("skill progress", () => {
  const a = (score: number, day: number, skill = "speaking_fluency" as const) => ({
    skill, score, confidence: "medium" as const, assessed_at: `2026-11-${String(day).padStart(2, "0")}T10:00:00Z`,
  });

  it("reports insufficient data below the minimum sample", () => {
    expect(skillProgress([a(70, 1), a(72, 2)], "speaking_fluency")).toEqual({ status: "insufficient", count: 2, needed: 3 });
    expect(skillProgress([a(70, 1), a(72, 2), a(74, 3)], "grammar_accuracy")).toMatchObject({ status: "insufficient", count: 0 });
  });

  it("uses the most recent score and only shows a delta with 6+ assessments", () => {
    const three = skillProgress([a(60, 1), a(70, 3), a(65, 2)], "speaking_fluency");
    expect(three).toMatchObject({ status: "ok", latest: 70, delta: null, count: 3 });
    const six = skillProgress([a(60, 1), a(60, 2), a(60, 3), a(70, 4), a(70, 5), a(70, 6)], "speaking_fluency");
    expect(six).toMatchObject({ latest: 70, delta: 10 });
  });
});

import { formatDuration } from "@/lib/utils";
describe("formatDuration", () => {
  it("formats study time", () => {
    expect(formatDuration(0)).toBe("0m");
    expect(formatDuration(42)).toBe("42s");
    expect(formatDuration(600)).toBe("10m");
    expect(formatDuration(3900)).toBe("1h 05m");
  });
});

import { buildAlexInstructions } from "@/lib/voice/alex";
import { pickTopic, TOPICS } from "@/lib/voice/topics";
describe("Alex coach", () => {
  const base = { displayName: "Soroush", level: "B2", targetLevel: "C1", persianSupportLevel: 0, topic: TOPICS[0], maxMinutes: 20 };
  it("builds instructions with learner context and Persian policy", () => {
    const s = buildAlexInstructions({ ...base, memory: ["Often says 'I am agree'"] });
    expect(s).toContain("Soroush");
    expect(s).toContain("Never use Persian");
    expect(s).toContain("I am agree");
    expect(s).toContain(TOPICS[0].opener);
    expect(buildAlexInstructions({ ...base, persianSupportLevel: 3 })).toContain("in Persian");
  });
  it("stays well under the 16k-token instruction limit", () => {
    const s = buildAlexInstructions({ ...base, memory: Array.from({ length: 50 }, (_, i) => `memory item ${i} `.repeat(10)) });
    expect(s.length / 4).toBeLessThan(8000);
  });
  it("avoids recently used topics", () => {
    const recent = TOPICS.slice(0, TOPICS.length - 1).map((t) => t.id);
    expect(pickTopic(recent, 0.5).id).toBe(TOPICS[TOPICS.length - 1].id);
    expect(TOPICS.map((t) => t.id)).toContain(pickTopic(TOPICS.map((t) => t.id), 0.99).id);
  });
});

import { normalizeSupabaseUrl } from "@/lib/env";
describe("normalizeSupabaseUrl", () => {
  it("reduces dashboard URL variants to the project origin", () => {
    const o = "https://abcd.supabase.co";
    for (const v of [o, `${o}/`, `${o}/rest/v1`, `${o}/rest/v1/`, `${o}/auth/v1`, ` ${o} `, "abcd.supabase.co"]) {
      expect(normalizeSupabaseUrl(v)).toBe(o);
    }
    expect(normalizeSupabaseUrl("http://localhost:54321")).toBe("http://localhost:54321");
    expect(normalizeSupabaseUrl("")).toBeNull();
    expect(normalizeSupabaseUrl(undefined)).toBeNull();
  });
});
