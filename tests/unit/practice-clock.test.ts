import { describe, expect, it } from "vitest";
import { IDLE_AFTER_MS, interact, newClock, tick } from "@/lib/learning/practice-clock";

describe("practice clock", () => {
  it("counts only visible, active, recently-interacted seconds", () => {
    let c = newClock(0);
    c = tick(c, 1000, true);
    expect(c.seconds).toBe(1);
    c = tick(c, 2000, false); // tab hidden
    expect(c.seconds).toBe(1);
    expect(tick({ ...c, paused: true }, 3000, true).seconds).toBe(1); // paused
    c = tick(c, IDLE_AFTER_MS + 5000, true); // idle for too long
    expect(c.seconds).toBe(1);
    c = interact(c, IDLE_AFTER_MS + 6000);
    c = tick(c, IDLE_AFTER_MS + 7000, true);
    expect(c.seconds).toBe(2);
  });
});
