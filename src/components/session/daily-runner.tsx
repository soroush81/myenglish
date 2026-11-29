"use client";

import { Check, Pause, Play } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { PracticePauseContext } from "@/components/practice/pause-context";
import { Button } from "@/components/ui/button";
import { cn, formatDuration } from "@/lib/utils";

export type RunnerBlock = {
  activity: string;
  label: string;
  minutes: number;
  doneSeconds: number;
  complete: boolean;
};

/**
 * Guided 60-minute flow. Progress per block is the real time recorded for that activity today;
 * nothing is marked complete until its planned time is actually reached.
 */
export function DailyRunner({
  blocks,
  current,
  totalSeconds,
  goalSeconds,
  pausable,
  children,
}: {
  blocks: RunnerBlock[];
  current: string;
  totalSeconds: number;
  goalSeconds: number;
  pausable: boolean;
  children: ReactNode;
}) {
  const [paused, setPaused] = useState(false);
  const idx = blocks.findIndex((b) => b.activity === current);
  const next = blocks.slice(idx + 1).find((b) => !b.complete) ?? null;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <h1 className="text-2xl font-semibold tracking-tight">Today&apos;s session</h1>
          <p className="text-sm tabular-nums text-muted-foreground">
            {formatDuration(totalSeconds)} of {formatDuration(goalSeconds)} practiced today
          </p>
        </div>
        <div className="flex gap-2">
          {pausable ? (
            <Button variant={paused ? "default" : "outline"} onClick={() => setPaused((p) => !p)} aria-pressed={paused}>
              {paused ? <Play /> : <Pause />} {paused ? "Resume" : "Pause"}
            </Button>
          ) : null}
          <Button asChild variant="outline">
            <Link href="/session?block=report">Daily report</Link>
          </Button>
        </div>
      </div>

      <ol className="grid grid-cols-5 gap-1.5" aria-label="Session blocks">
        {blocks.map((b, i) => (
          <li key={b.activity}>
            <Link
              href={`/session?block=${b.activity}`}
              aria-current={b.activity === current ? "step" : undefined}
              className={cn(
                "flex h-full flex-col gap-1 rounded-lg border p-2 text-xs transition-colors hover:bg-accent/60",
                b.activity === current && "border-primary bg-primary/5",
              )}
            >
              <span className="flex items-center gap-1 font-medium">
                {b.complete ? <Check className="size-3.5 text-success" /> : <span className="text-muted-foreground">{i + 1}</span>}
                <span className="truncate">{b.label}</span>
              </span>
              <span className="tabular-nums text-muted-foreground">
                {Math.floor(b.doneSeconds / 60)}/{b.minutes}m
              </span>
              <span className="h-1 overflow-hidden rounded-full bg-muted">
                <span className="block h-full rounded-full bg-primary" style={{ width: `${Math.min(100, (b.doneSeconds / (b.minutes * 60)) * 100)}%` }} />
              </span>
            </Link>
          </li>
        ))}
      </ol>

      {paused ? (
        <div role="status" className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
          Paused. Time isn&apos;t counted until you resume.
        </div>
      ) : null}

      <PracticePauseContext value={paused}>
        <div className={cn(paused && "pointer-events-none opacity-50")} aria-hidden={paused}>
          {children}
        </div>
      </PracticePauseContext>

      {next ? (
        <div className="flex justify-end">
          <Button asChild variant="outline">
            <Link href={`/session?block=${next.activity}`}>Next: {next.label} →</Link>
          </Button>
        </div>
      ) : null}
    </div>
  );
}
