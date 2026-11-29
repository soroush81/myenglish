import type { Activity } from "@/lib/db/types";

export type CurriculumBlock = {
  activity: Activity;
  label: string;
  minutes: number;
  description: string;
  href: string;
};

/** The fixed 60-minute daily structure. Order matters: speaking first while energy is highest. */
export const DAILY_BLOCKS: readonly CurriculumBlock[] = [
  { activity: "speaking", label: "Speaking", minutes: 20, description: "Live conversation with Alex", href: "/speaking" },
  { activity: "listening", label: "Listening", minutes: 15, description: "Authentic American English audio", href: "/listening" },
  { activity: "shadowing", label: "Shadowing", minutes: 10, description: "Rhythm, stress, connected speech", href: "/shadowing" },
  { activity: "expressions", label: "Expressions", minutes: 10, description: "Idioms, phrasal verbs, collocations", href: "/vocabulary?mode=expressions" },
  { activity: "recall", label: "Active recall", minutes: 5, description: "Review mistakes and vocabulary", href: "/vocabulary?mode=review" },
] as const;

export const DAILY_TOTAL_MINUTES = DAILY_BLOCKS.reduce((s, b) => s + b.minutes, 0);

export const ACTIVITY_SECONDS_COLUMN: Record<Activity, `${Activity}_seconds`> = {
  speaking: "speaking_seconds",
  listening: "listening_seconds",
  shadowing: "shadowing_seconds",
  expressions: "expressions_seconds",
  recall: "recall_seconds",
};

/** Calendar date (YYYY-MM-DD) in the learner's timezone. Falls back to UTC for invalid zones. */
export function localDate(timeZone: string, now: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

/** Shift a YYYY-MM-DD date by whole days (calendar arithmetic, no timezone drift). */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export type BlockProgress = CurriculumBlock & { doneSeconds: number; plannedSeconds: number; ratio: number; complete: boolean };

/** Merge tracked seconds into the plan. A block is complete only when its real active time reaches the plan. */
export function blockProgress(tracked: Partial<Record<Activity, number>>): BlockProgress[] {
  return DAILY_BLOCKS.map((b) => {
    const plannedSeconds = b.minutes * 60;
    const doneSeconds = Math.max(0, tracked[b.activity] ?? 0);
    const ratio = Math.min(1, doneSeconds / plannedSeconds);
    return { ...b, doneSeconds, plannedSeconds, ratio, complete: doneSeconds >= plannedSeconds };
  });
}

/** The next block to do today: first incomplete one, or null when all are done. */
export function nextBlock(progress: BlockProgress[]): BlockProgress | null {
  return progress.find((p) => !p.complete) ?? null;
}
