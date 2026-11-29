/**
 * Honest active-time clock for practice activities: a second counts only while the page is visible,
 * the activity isn't paused, and the learner interacted within the idle window. Pure; the browser
 * hook drives it with a 1-second tick.
 */
export const IDLE_AFTER_MS = 90_000;

export type ClockState = { seconds: number; lastInteraction: number; paused: boolean };

export function newClock(now: number): ClockState {
  return { seconds: 0, lastInteraction: now, paused: false };
}

export function tick(state: ClockState, now: number, visible: boolean): ClockState {
  if (state.paused || !visible || now - state.lastInteraction > IDLE_AFTER_MS) return state;
  return { ...state, seconds: state.seconds + 1 };
}

export function interact(state: ClockState, now: number): ClockState {
  return { ...state, lastInteraction: now };
}

export function isIdle(state: ClockState, now: number) {
  return now - state.lastInteraction > IDLE_AFTER_MS;
}
