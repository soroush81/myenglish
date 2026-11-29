/**
 * Spaced repetition (SM-2 variant) driven by actual recall performance.
 * Grades: 1 = forgot (again), 3 = hard, 4 = good, 5 = easy.
 */

export type ReviewGrade = 1 | 3 | 4 | 5;

export type SrsState = {
  ease_factor: number;
  interval_days: number;
  repetitions: number;
  lapses: number;
};

export type SrsResult = SrsState & { due_at: string; last_grade: ReviewGrade };

const MIN_EASE = 1.3;
const MAX_EASE = 3.0;

export function scheduleReview(state: SrsState, grade: ReviewGrade, now: Date = new Date()): SrsResult {
  let { ease_factor: ef, interval_days: interval, repetitions: reps, lapses } = state;

  if (grade < 3) {
    // Failed recall: relearn soon (10 minutes), count a lapse, lower the ease.
    reps = 0;
    lapses += 1;
    ef = Math.max(MIN_EASE, ef - 0.2);
    return { ease_factor: round2(ef), interval_days: 0, repetitions: reps, lapses, last_grade: grade, due_at: new Date(now.getTime() + 10 * 60_000).toISOString() };
  }

  reps += 1;
  if (reps === 1) interval = grade === 5 ? 3 : 1;
  else if (reps === 2) interval = grade === 3 ? 3 : 6;
  else interval = Math.round(interval * (grade === 3 ? Math.max(1.2, ef - 0.3) : grade === 5 ? ef + 0.3 : ef));

  // SM-2 ease update: q=5 → +0.1, q=4 → 0, q=3 → −0.14
  ef = Math.min(MAX_EASE, Math.max(MIN_EASE, ef + (0.1 - (5 - grade) * (0.08 + (5 - grade) * 0.02))));
  interval = Math.min(interval, 365);
  return {
    ease_factor: round2(ef),
    interval_days: interval,
    repetitions: reps,
    lapses,
    last_grade: grade,
    due_at: new Date(now.getTime() + interval * 86_400_000).toISOString(),
  };
}

/** Mastery from the schedule: mastered once it survives a 3-week interval. */
export function masteryFor(s: Pick<SrsState, "interval_days" | "repetitions">): "new" | "learning" | "reviewing" | "mastered" {
  if (s.repetitions === 0) return s.interval_days === 0 ? "learning" : "new";
  if (s.interval_days >= 21 && s.repetitions >= 3) return "mastered";
  if (s.interval_days >= 6) return "reviewing";
  return "learning";
}

/**
 * Order due items: most overdue first, but items the learner repeatedly fails to use correctly
 * (lapses, failed active use) jump ahead; recurring mistakes weigh more than single ones.
 */
export function reviewPriority(item: { due_at: string; lapses: number; failed_use_count?: number; occurrences?: number }, now = Date.now()): number {
  const overdueDays = Math.max(0, (now - Date.parse(item.due_at)) / 86_400_000);
  return overdueDays + item.lapses * 2 + (item.failed_use_count ?? 0) * 2 + Math.max(0, (item.occurrences ?? 1) - 1);
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
