import { z } from "zod";

/** A finished transcript turn, used to persist turns and to restore context after a reconnect. */
export const turnSchema = z.object({
  index: z.number().int().min(0).max(5000),
  speaker: z.enum(["user", "coach"]),
  text: z.string().trim().min(1).max(4000),
  startMs: z.number().int().min(0).nullable().optional(),
  endMs: z.number().int().min(0).nullable().optional(),
});
export type TurnInput = z.infer<typeof turnSchema>;

export const createVoiceSessionSchema = z.object({
  /** Browser SDP offer. */
  sdp: z.string().min(10).max(30_000).refine((s) => s.startsWith("v=0"), "Invalid SDP offer"),
  /** Present on reconnect: continue the same learning session. */
  learningSessionId: z.uuid().optional(),
  /** Recent turns to restore conversational continuity after a reconnect (text only). */
  history: z.array(turnSchema.pick({ speaker: true, text: true })).max(40).optional(),
});

export type CreateVoiceSessionResponse = {
  sdp: string;
  learningSessionId: string;
  providerSessionId: string;
  model: string;
  topic: { id: string; category: string };
  maxSessionSeconds: number;
};

export const geminiTokenSchema = z.object({
  learningSessionId: z.uuid().optional(),
  history: z.array(turnSchema.pick({ speaker: true, text: true })).max(40).optional(),
  /** Gemini session-resumption handle from the previous connection (opaque). */
  resumeHandle: z.string().min(1).max(4000).optional(),
});

export type GeminiTokenResponse = {
  /** Single-use ephemeral token (not the API key). Model + instructions are locked server-side. */
  token: string;
  model: string;
  learningSessionId: string;
  topic: { id: string; category: string };
  maxSessionSeconds: number;
};

export const saveTurnsSchema = z.object({ turns: z.array(turnSchema).min(1).max(100) });

export const endSessionSchema = z.object({
  /** Client-measured connected seconds; the server caps it at real elapsed time. */
  activeSeconds: z.number().int().min(0).max(4 * 3600),
  /** Billable seconds reported by the Live session (session.usage.updated / session.closed). */
  usageSeconds: z.number().int().min(0).max(4 * 3600).optional(),
  reason: z.enum(["user_ended", "time_limit", "expired", "content", "connection_lost", "error", "page_closed"]),
});

export type ApiError = { error: { code: string; message: string } };
