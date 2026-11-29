"use client";

import { Loader2, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import type { AnalyzeResponse } from "@/lib/analysis/report";
import { FeedbackReportView } from "./feedback-report";

type State =
  | { kind: "loading" }
  | { kind: "done"; data: AnalyzeResponse }
  | { kind: "error"; message: string };

/** Requests (or re-reads) the analysis for a finished session and renders it. */
export function SessionFeedback({ sessionId }: { sessionId: string }) {
  const [state, setState] = useState<State>({ kind: "loading" });

  const run = useCallback(async () => {
    try {
      const res = await fetch(`/api/sessions/${sessionId}/analyze`, { method: "POST" });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setState({ kind: "error", message: body?.error?.message ?? `Analysis failed (${res.status}).` });
        return;
      }
      if (body?.status !== "ready" && body?.status !== "insufficient") {
        setState({ kind: "error", message: "The analysis response was incomplete. Try again." });
        return;
      }
      setState({ kind: "done", data: body as AnalyzeResponse });
    } catch {
      setState({ kind: "error", message: "Couldn't reach the server. Check your connection." });
    }
  }, [sessionId]);

  useEffect(() => {
    let cancelled = false;
    // Kick off the analysis once on mount; the state updates happen after the request resolves.
    void (async () => {
      if (!cancelled) await run();
    })();
    return () => {
      cancelled = true;
    };
  }, [run]);

  if (state.kind === "loading") {
    return (
      <div role="status" className="flex flex-col items-center gap-2 py-6 text-sm text-muted-foreground">
        <Loader2 className="size-6 animate-spin text-primary" />
        Alex is reviewing your conversation… (about 10–30 seconds)
      </div>
    );
  }
  if (state.kind === "error") {
    return (
      <div className="flex flex-col items-center gap-3 py-4 text-center">
        <p role="alert" className="text-sm text-destructive">{state.message}</p>
        <Button
          variant="outline"
          onClick={() => {
            setState({ kind: "loading" });
            void run();
          }}
        >
          <RotateCcw /> Try the analysis again
        </Button>
      </div>
    );
  }
  if (state.data.status === "insufficient") {
    return <p className="py-4 text-center text-sm text-muted-foreground">{state.data.message}</p>;
  }
  return <FeedbackReportView report={state.data.report} />;
}
