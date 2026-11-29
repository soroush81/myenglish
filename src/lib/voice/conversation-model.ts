import type { Speaker, TranscriptSegment } from "./engine";

/** One transcript turn as shown in the UI and persisted to the database. */
export type Turn = {
  /** Unique across reconnects: `${epoch}:${segmentId}`. */
  key: string;
  speaker: Speaker;
  text: string;
  /** Milliseconds since the conversation started (monotonic across reconnects). */
  startMs: number;
  endMs: number;
  final: boolean;
  /** Sequential index assigned when the turn is final (order of persistence). */
  index: number | null;
};

export type ConversationModel = { turns: Turn[]; nextIndex: number };

export const emptyModel: ConversationModel = { turns: [], nextIndex: 0 };

/**
 * Merge a provider transcript segment into the model.
 * `epoch` distinguishes connections (segment IDs restart after a reconnect) and `offsetMs` shifts
 * the provider's session timeline onto the conversation timeline.
 */
export function applySegment(model: ConversationModel, epoch: number, offsetMs: number, seg: TranscriptSegment): ConversationModel {
  const key = `${epoch}:${seg.id}`;
  const text = seg.text.trim();
  const i = model.turns.findIndex((t) => t.key === key);
  const existing = i >= 0 ? model.turns[i] : null;
  if (existing?.final) return model; // final segments never change

  let nextIndex = model.nextIndex;
  let index: number | null = existing?.index ?? null;
  if (seg.final && text && index === null) index = nextIndex++;

  const turn: Turn = {
    key,
    speaker: seg.speaker,
    text,
    startMs: offsetMs + seg.startMs,
    endMs: offsetMs + Math.max(seg.endMs, seg.startMs),
    final: seg.final,
    index,
  };

  // An empty final segment (e.g. suppressed backchannel) is dropped entirely.
  if (seg.final && !text) {
    return existing ? { turns: model.turns.filter((t) => t.key !== key), nextIndex } : model;
  }
  const turns = existing ? model.turns.map((t, j) => (j === i ? turn : t)) : [...model.turns, turn];
  return { turns, nextIndex };
}

/** Finalize turns still open (e.g. the connection dropped mid-sentence) so they are kept and saved. */
export function finalizeOpenTurns(model: ConversationModel): ConversationModel {
  if (!model.turns.some((t) => !t.final)) return model;
  let nextIndex = model.nextIndex;
  const turns = model.turns
    .filter((t) => t.final || t.text)
    .map((t) => (t.final ? t : { ...t, final: true, index: nextIndex++ }));
  return { turns, nextIndex };
}

/** Final turns not yet persisted, in index order. */
export function unsavedTurns(model: ConversationModel, savedKeys: ReadonlySet<string>): (Turn & { index: number })[] {
  return model.turns
    .filter((t): t is Turn & { index: number } => t.final && t.index !== null && !savedKeys.has(t.key))
    .sort((a, b) => a.index - b.index);
}

/** Recent final turns as text history for restoring context after a reconnect. */
export function historyForReconnect(model: ConversationModel, max = 40): { speaker: Speaker; text: string }[] {
  return model.turns
    .filter((t) => t.final && t.text)
    .slice(-max)
    .map((t) => ({ speaker: t.speaker, text: t.text.slice(0, 4000) }));
}

/** Basic live stats from the transcript (no AI judgment involved). */
export function transcriptStats(model: ConversationModel) {
  const final = model.turns.filter((t) => t.final);
  const userTurns = final.filter((t) => t.speaker === "user");
  const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
  const userWords = userTurns.reduce((n, t) => n + words(t.text), 0);
  const coachWords = final.filter((t) => t.speaker === "coach").reduce((n, t) => n + words(t.text), 0);
  return {
    turns: final.length,
    userTurns: userTurns.length,
    userWords,
    coachWords,
    /** Share of words spoken by the learner. */
    userShare: userWords + coachWords > 0 ? userWords / (userWords + coachWords) : null,
  };
}

/** Exponential backoff for reconnect attempts: 1s, 2s, 4s (capped). */
export function reconnectDelayMs(attempt: number) {
  return Math.min(4000, 1000 * 2 ** attempt);
}

export const MAX_RECONNECT_ATTEMPTS = 3;
