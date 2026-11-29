import type { TranscriptMetrics } from "./metrics";
import type { SessionAnalysis } from "./schema";

/** What session_feedback.report stores (schema_version 1). */
export type FeedbackReport = {
  schema_version: 1;
  analysis: SessionAnalysis;
  metrics: TranscriptMetrics;
  provider: "openai" | "gemini";
  model: string;
};

export type AnalyzeResponse =
  | { status: "ready"; report: FeedbackReport; createdAt: string }
  | { status: "insufficient"; metrics: TranscriptMetrics; message: string };
