"use client";

import { Check, Eye, PartyPopper, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { usePracticeTimer } from "@/components/practice/use-practice-timer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import type { ReviewCard } from "@/lib/data/vocabulary";
import { formatDuration } from "@/lib/utils";

const GRADES = [
  { grade: 1, label: "Again", hint: "Didn't get it", variant: "destructive" },
  { grade: 3, label: "Hard", hint: "Got it with effort", variant: "outline" },
  { grade: 4, label: "Good", hint: "Got it", variant: "secondary" },
  { grade: 5, label: "Easy", hint: "Instantly", variant: "default" },
] as const;

/** Normalize for a lenient typed-answer comparison (case, punctuation, contractions spacing). */
export function answersMatch(typed: string, target: string) {
  const n = (s: string) => s.toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim();
  const a = n(typed);
  const b = n(target);
  return a.length > 0 && (a === b || a.includes(b));
}

/** Active-recall review: the front asks the learner to PRODUCE the answer; they grade honestly after revealing. */
export function ReviewSession({ cards, persianSupport }: { cards: ReviewCard[]; persianSupport: number }) {
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [typed, setTyped] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<number[]>([]);
  const timer = usePracticeTimer("recall");

  if (cards.length === 0) {
    return (
      <Card className="items-center gap-3 py-10 text-center">
        <Check className="size-8 text-success" />
        <p className="font-medium">Nothing due right now</p>
        <p className="max-w-sm text-sm text-muted-foreground">
          Reviews come from your conversations and saved expressions. New ones are scheduled for the day after you learn them.
        </p>
      </Card>
    );
  }

  if (index >= cards.length) {
    const remembered = results.filter((g) => g >= 3).length;
    return (
      <Card className="items-center gap-4 py-10 text-center">
        <PartyPopper className="size-8 text-primary" />
        <p className="text-lg font-semibold">Review done</p>
        <p className="text-sm text-muted-foreground">
          You recalled {remembered} of {results.length}. Active time: {formatDuration(timer.seconds)}.
        </p>
        <p className="max-w-sm text-sm text-muted-foreground">Items you missed come back in 10 minutes; the rest are spaced out based on how well you knew them.</p>
        <Button asChild variant="outline">
          <Link href="/dashboard">Back to today</Link>
        </Button>
      </Card>
    );
  }

  const card = cards[index];
  const target = card.type === "vocabulary" ? card.item.expression : card.item.corrected_text;
  const match = revealed && typed.trim() ? answersMatch(typed, target) : null;

  async function grade(g: 1 | 3 | 4 | 5) {
    timer.interact();
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/reviews/${card.reviewId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ grade: g }),
      });
      if (!res.ok) throw new Error();
      setResults((r) => [...r, g]);
      setIndex((i) => i + 1);
      setRevealed(false);
      setTyped("");
    } catch {
      setError("Couldn't save that answer. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3 text-sm text-muted-foreground">
        <Progress value={(index / cards.length) * 100} className="flex-1" />
        <span className="tabular-nums">
          {index + 1}/{cards.length}
        </span>
        <span className="tabular-nums">{formatDuration(timer.seconds)}</span>
      </div>

      <Card className="min-h-72 gap-5 p-6">
        {card.type === "vocabulary" ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary">{card.item.kind.replace(/_/g, " ")}</Badge>
              <Badge variant="outline">{card.item.register}</Badge>
            </div>
            <div className="flex flex-col gap-1">
              <p className="text-sm text-muted-foreground">What&apos;s the expression that means…</p>
              <p className="text-xl font-semibold">{card.item.meaning}</p>
              {persianSupport > 0 && card.item.meaning_fa ? (
                <p dir="rtl" lang="fa" className="text-sm text-muted-foreground">{card.item.meaning_fa}</p>
              ) : null}
              {card.item.context ? <p className="text-xs text-muted-foreground">Context: {card.item.context}</p> : null}
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="destructive">Your mistake</Badge>
              {card.item.occurrences > 1 ? <Badge variant="secondary">×{card.item.occurrences}</Badge> : null}
            </div>
            <div className="flex flex-col gap-1">
              <p className="text-sm text-muted-foreground">Say it correctly:</p>
              <p className="text-xl font-semibold">&ldquo;{card.item.original_text}&rdquo;</p>
            </div>
          </>
        )}

        {!revealed ? (
          <form
            className="mt-auto flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              timer.interact();
              setRevealed(true);
            }}
          >
            <Input
              value={typed}
              onChange={(e) => {
                setTyped(e.target.value);
                timer.interact();
              }}
              placeholder="Say it out loud, or type it (optional)"
              aria-label="Your answer"
            />
            <Button type="submit" size="lg">
              <Eye /> Reveal
            </Button>
          </form>
        ) : (
          <div className="mt-auto flex flex-col gap-4">
            <div className="flex flex-col gap-1 rounded-lg bg-muted p-3">
              <p className="text-lg font-semibold">{target}</p>
              {card.type === "vocabulary" && card.item.example ? <p className="text-sm italic">&ldquo;{card.item.example}&rdquo;</p> : null}
              {card.type === "mistake" ? (
                <>
                  {card.item.natural_alternative ? (
                    <p className="text-sm">
                      <span className="text-muted-foreground">Natural: </span>&ldquo;{card.item.natural_alternative}&rdquo;
                    </p>
                  ) : null}
                  <p className="text-sm text-muted-foreground">{card.item.explanation}</p>
                  {persianSupport > 0 && card.item.explanation_fa ? (
                    <p dir="rtl" lang="fa" className="text-sm text-muted-foreground">{card.item.explanation_fa}</p>
                  ) : null}
                </>
              ) : null}
              {match !== null ? (
                <p className={match ? "text-sm text-success" : "text-sm text-warning"}>
                  {match ? "Your typed answer matches." : "Your typed answer differs. Compare carefully."}
                </p>
              ) : null}
            </div>
            <p className="text-sm text-muted-foreground">How well did you recall it?</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {GRADES.map((g) => (
                <Button key={g.grade} variant={g.variant} disabled={saving} onClick={() => grade(g.grade)} className="h-auto flex-col py-2">
                  <span>{g.label}</span>
                  <span className="text-[11px] font-normal opacity-80">{g.hint}</span>
                </Button>
              ))}
            </div>
          </div>
        )}
        {error ? (
          <p role="alert" className="flex items-center gap-2 text-sm text-destructive">
            <RotateCcw className="size-4" /> {error}
          </p>
        ) : null}
      </Card>
    </div>
  );
}
