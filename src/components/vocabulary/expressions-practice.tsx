"use client";

import { CheckCircle2, Loader2, Plus, Send, Sparkles, XCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { usePracticeTimer } from "@/components/practice/use-practice-timer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { readJson } from "@/lib/http";
import type { LibraryItem } from "@/lib/data/vocabulary";
import { formatDuration } from "@/lib/utils";

type Suggestion = {
  expression: string;
  kind: LibraryItem["kind"];
  meaning: string;
  meaning_fa: string | null;
  example: string;
  register: LibraryItem["register"];
  difficulty: LibraryItem["difficulty"];
};

type Verdict = { uses_expression: boolean; correct: boolean; natural: boolean; feedback: string; improved: string | null; counted: boolean };

/** Native-expressions block: learn new items and prove you can USE them in your own sentences. */
export function ExpressionsPractice({ items, persianSupport }: { items: LibraryItem[]; persianSupport: number }) {
  const router = useRouter();
  const timer = usePracticeTimer("expressions");
  const [suggestions, setSuggestions] = useState<Suggestion[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<Set<string>>(new Set());

  // Practice the newest items that aren't actively used yet, weakest first.
  const toPractice = items
    .filter((i) => i.mastery_status !== "mastered")
    .sort((a, b) => a.active_use_count - b.active_use_count || b.failed_use_count - a.failed_use_count)
    .slice(0, 8);

  async function suggest() {
    timer.interact();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/vocabulary/suggest", { method: "POST" });
      const { ok, body: parsed, message } = await readJson(res);
      const body = parsed as any; // eslint-disable-line @typescript-eslint/no-explicit-any
      if (!ok) throw new Error(message ?? "Couldn't get suggestions.");
      setSuggestions(body.expressions);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function save(s: Suggestion) {
    timer.interact();
    const res = await fetch("/api/vocabulary", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...s, source: "expressions" }),
    });
    if (res.ok || res.status === 409) {
      setSaved((prev) => new Set(prev).add(s.expression));
      router.refresh();
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Learn it, then prove you can use it: write your own sentence and get instant feedback. Active time {formatDuration(timer.seconds)}.
        </p>
        <Button onClick={suggest} disabled={loading}>
          {loading ? <Loader2 className="animate-spin" /> : <Sparkles />} Get 5 new expressions
        </Button>
      </div>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}

      {suggestions ? (
        <Card>
          <p className="text-sm font-semibold">Suggested for you</p>
          <ul className="grid gap-3 sm:grid-cols-2">
            {suggestions.map((s) => (
              <li key={s.expression} className="flex flex-col gap-1 rounded-lg border p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{s.expression}</span>
                  <Badge variant="secondary">{s.kind.replace(/_/g, " ")}</Badge>
                  <Badge variant="outline">{s.difficulty}</Badge>
                </div>
                <p className="text-sm text-muted-foreground">{s.meaning}</p>
                {persianSupport > 0 && s.meaning_fa ? <p dir="rtl" lang="fa" className="text-sm text-muted-foreground">{s.meaning_fa}</p> : null}
                <p className="text-sm italic">&ldquo;{s.example}&rdquo;</p>
                <Button size="sm" variant={saved.has(s.expression) ? "secondary" : "outline"} disabled={saved.has(s.expression)} onClick={() => save(s)} className="mt-1 self-start">
                  {saved.has(s.expression) ? <CheckCircle2 /> : <Plus />} {saved.has(s.expression) ? "Saved" : "Save to library"}
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {toPractice.length === 0 ? (
        <EmptyState title="No expressions to practice yet">Get suggestions above, or have a conversation: Alex adds useful expressions after each one.</EmptyState>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {toPractice.map((item) => (
            <UseItCard key={item.id} item={item} persianSupport={persianSupport} onInteract={timer.interact} />
          ))}
        </div>
      )}
    </div>
  );
}

function UseItCard({ item, persianSupport, onInteract }: { item: LibraryItem; persianSupport: number; onInteract: () => void }) {
  const [sentence, setSentence] = useState("");
  const [checking, setChecking] = useState(false);
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function check(e: React.FormEvent) {
    e.preventDefault();
    onInteract();
    setChecking(true);
    setError(null);
    try {
      const res = await fetch("/api/vocabulary/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vocabularyId: item.id, sentence }),
      });
      const { ok, body: parsed, message } = await readJson(res);
      const body = parsed as any; // eslint-disable-line @typescript-eslint/no-explicit-any
      if (!ok) throw new Error(message ?? "Couldn't check that.");
      setVerdict(body);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setChecking(false);
    }
  }

  const ok = verdict && verdict.uses_expression && verdict.correct;
  return (
    <Card className="gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-lg font-semibold">{item.expression}</span>
        <Badge variant="secondary">{item.register}</Badge>
        {item.active_use_count > 0 ? <Badge variant="success">used ×{item.active_use_count}</Badge> : null}
      </div>
      <p className="text-sm text-muted-foreground">{item.meaning}</p>
      {persianSupport > 0 && item.meaning_fa ? <p dir="rtl" lang="fa" className="text-sm text-muted-foreground">{item.meaning_fa}</p> : null}
      {item.example ? <p className="text-sm italic">&ldquo;{item.example}&rdquo;</p> : null}
      <form onSubmit={check} className="flex gap-2">
        <Input
          value={sentence}
          onChange={(e) => {
            setSentence(e.target.value);
            onInteract();
          }}
          placeholder="Use it in your own sentence…"
          aria-label={`Your sentence using ${item.expression}`}
          minLength={3}
        />
        <Button type="submit" size="icon" disabled={checking || sentence.trim().length < 3} aria-label="Check my sentence">
          {checking ? <Loader2 className="animate-spin" /> : <Send />}
        </Button>
      </form>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {verdict ? (
        <div className="flex flex-col gap-1 rounded-lg bg-muted p-3 text-sm">
          <p className="flex items-center gap-2 font-medium">
            {ok ? <CheckCircle2 className="size-4 text-success" /> : <XCircle className="size-4 text-warning" />}
            {ok ? (verdict.natural ? "Correct and natural" : "Correct, but could sound more natural") : "Not quite"}
          </p>
          <p className="text-muted-foreground">{verdict.feedback}</p>
          {verdict.improved ? <p>Try: &ldquo;{verdict.improved}&rdquo;</p> : null}
        </div>
      ) : null}
    </Card>
  );
}
