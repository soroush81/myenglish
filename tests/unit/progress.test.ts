import { describe, expect, it } from "vitest";
import { consistency, percentChange, pronunciationTrack, rangeDates, retention, skillTrack, studySeries, totalMinutes } from "@/lib/learning/progress";

const row = (d: string, speaking = 0, listening = 0) => ({ progress_date: d, speaking_seconds: speaking, listening_seconds: listening, shadowing_seconds: 0, expressions_seconds: 0, recall_seconds: 0 });

describe("progress aggregations", () => {
  it("builds the date range ending today", () => {
    const w = rangeDates("week", "2026-11-29");
    expect(w).toHaveLength(7);
    expect([w[0], w[6]]).toEqual(["2026-11-23", "2026-11-29"]);
    expect(rangeDates("month", "2026-11-29")).toHaveLength(30);
  });

  it("aggregates study minutes per day and activity, with zeros for missing days", () => {
    const dates = rangeDates("week", "2026-11-29");
    const s = studySeries([row("2026-11-29", 1200, 600), row("2026-11-01", 9999)], dates);
    expect(s.at(-1)).toMatchObject({ total: 30, minutes: { speaking: 20, listening: 10 } });
    expect(s[0].total).toBe(0);
    expect(totalMinutes(s)).toBe(30);
  });

  it("counts consistency only on days with ≥ 15 real minutes", () => {
    const dates = rangeDates("week", "2026-11-29");
    expect(consistency([row("2026-11-29", 900), row("2026-11-28", 899), row("2026-10-01", 3600)], dates)).toEqual({ activeDays: 1, days: 7, percent: 14 });
  });

  it("reports insufficient data, then daily-mean trends", () => {
    const a = (score: number, at: string) => ({ skill: "speaking_fluency", score, assessed_at: at });
    expect(skillTrack([a(60, "2026-11-20T10:00:00Z")], "speaking_fluency")).toEqual({ status: "insufficient", count: 1, needed: 3 });
    const t = skillTrack([a(60, "2026-11-20T10:00:00Z"), a(64, "2026-11-20T18:00:00Z"), a(70, "2026-11-25T10:00:00Z")], "speaking_fluency");
    expect(t).toMatchObject({ status: "ok", latest: 70, first: 62, change: 8, count: 3 });
  });

  it("derives pronunciation intelligibility from shadowing attempts", () => {
    const t = pronunciationTrack([0.8, 0.9, 1].map((m, i) => ({ match_ratio: m, created_at: `2026-11-2${i}T10:00:00Z` })));
    expect(t).toMatchObject({ status: "ok", latest: 100, first: 80 });
  });

  it("computes retention only with enough reviews", () => {
    expect(retention([{ last_grade: 4 }]).status).toBe("insufficient");
    expect(retention([4, 5, 1, 3, 4].map((g) => ({ last_grade: g })))).toMatchObject({ status: "ok", percent: 80 });
    expect(percentChange(120, 100)).toBe(20);
    expect(percentChange(50, 0)).toBeNull();
  });
});
