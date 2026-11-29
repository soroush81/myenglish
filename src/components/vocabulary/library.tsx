"use client";

import { Plus, Search, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { LibraryItem } from "@/lib/data/vocabulary";

const KINDS = ["all", "expression", "phrasal_verb", "idiom", "collocation", "slang", "reaction", "sentence_pattern"] as const;
const MASTERY = ["all", "new", "learning", "reviewing", "mastered"] as const;
const MASTERY_VARIANT = { new: "outline", learning: "warning", reviewing: "default", mastered: "success" } as const;

export function filterLibrary(items: LibraryItem[], q: string, kind: string, mastery: string) {
  const query = q.trim().toLowerCase();
  return items.filter(
    (i) =>
      (kind === "all" || i.kind === kind) &&
      (mastery === "all" || i.mastery_status === mastery) &&
      (!query || i.expression.toLowerCase().includes(query) || i.meaning.toLowerCase().includes(query)),
  );
}

export function Library({ items, persianSupport }: { items: LibraryItem[]; persianSupport: number }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<string>("all");
  const [mastery, setMastery] = useState<string>("all");
  const [adding, setAdding] = useState(false);
  const filtered = useMemo(() => filterLibrary(items, q, kind, mastery), [items, q, kind, mastery]);

  async function remove(id: string) {
    if (!confirm("Remove this expression and its reviews?")) return;
    const res = await fetch(`/api/vocabulary/${id}`, { method: "DELETE" });
    if (res.ok) router.refresh();
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="relative min-w-48 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search expressions or meanings" className="pl-9" aria-label="Search" />
        </div>
        <select aria-label="Type" value={kind} onChange={(e) => setKind(e.target.value)} className="h-10 rounded-lg border bg-card px-3 text-sm">
          {KINDS.map((k) => (
            <option key={k} value={k}>{k === "all" ? "All types" : k.replace(/_/g, " ")}</option>
          ))}
        </select>
        <select aria-label="Mastery" value={mastery} onChange={(e) => setMastery(e.target.value)} className="h-10 rounded-lg border bg-card px-3 text-sm">
          {MASTERY.map((m) => (
            <option key={m} value={m}>{m === "all" ? "Any mastery" : m}</option>
          ))}
        </select>
        <Button variant="outline" onClick={() => setAdding((a) => !a)}>
          <Plus /> Add
        </Button>
      </div>

      {adding ? <AddForm onDone={() => { setAdding(false); router.refresh(); }} /> : null}

      {items.length === 0 ? (
        <EmptyState title="Your library is empty">Expressions from conversations and the Expressions tab are saved here automatically.</EmptyState>
      ) : filtered.length === 0 ? (
        <EmptyState title="No matches" />
      ) : (
        <Card className="gap-0 p-0">
          <ul className="divide-y">
            {filtered.map((i) => (
              <li key={i.id} className="flex items-start gap-3 p-4">
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{i.expression}</span>
                    <Badge variant={MASTERY_VARIANT[i.mastery_status]}>{i.mastery_status}</Badge>
                    <Badge variant="secondary">{i.kind.replace(/_/g, " ")}</Badge>
                    <span className="text-xs text-muted-foreground">{i.register} · {i.difficulty}</span>
                  </div>
                  <p className="text-sm text-muted-foreground">{i.meaning}</p>
                  {persianSupport > 0 && i.meaning_fa ? <p dir="rtl" lang="fa" className="text-sm text-muted-foreground">{i.meaning_fa}</p> : null}
                  {i.example ? <p className="text-sm italic">&ldquo;{i.example}&rdquo;</p> : null}
                  <p className="text-xs text-muted-foreground">
                    Learned {new Date(i.learned_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                    {i.context ? ` · ${i.context}` : ""} · used actively ×{i.active_use_count}
                    {i.due_at ? ` · next review ${new Date(i.due_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : ""}
                  </p>
                </div>
                <Button variant="ghost" size="icon" aria-label={`Remove ${i.expression}`} onClick={() => remove(i.id)}>
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

function AddForm({ onDone }: { onDone: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setPending(true);
    setError(null);
    const res = await fetch("/api/vocabulary", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.fromEntries([...f.entries()].filter(([, v]) => v !== ""))),
    });
    setPending(false);
    if (res.ok) return onDone();
    setError((await res.json().catch(() => null))?.error?.message ?? "Couldn't save.");
  }
  return (
    <Card>
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="v-expr">Expression</Label>
          <Input id="v-expr" name="expression" required maxLength={200} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="v-kind">Type</Label>
          <select id="v-kind" name="kind" className="h-10 rounded-lg border bg-card px-3 text-sm" defaultValue="expression">
            {KINDS.filter((k) => k !== "all").map((k) => (
              <option key={k} value={k}>{k.replace(/_/g, " ")}</option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5 sm:col-span-2">
          <Label htmlFor="v-meaning">Meaning</Label>
          <Input id="v-meaning" name="meaning" required maxLength={1000} />
        </div>
        <div className="flex flex-col gap-1.5 sm:col-span-2">
          <Label htmlFor="v-example">Example (optional)</Label>
          <Input id="v-example" name="example" maxLength={1000} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="v-register">Register</Label>
          <select id="v-register" name="register" className="h-10 rounded-lg border bg-card px-3 text-sm" defaultValue="neutral">
            {["formal", "neutral", "informal", "slang"].map((r) => <option key={r}>{r}</option>)}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="v-diff">Level</Label>
          <select id="v-diff" name="difficulty" className="h-10 rounded-lg border bg-card px-3 text-sm" defaultValue="B2">
            {["B1", "B2", "C1", "C2"].map((r) => <option key={r}>{r}</option>)}
          </select>
        </div>
        {error ? <p role="alert" className="text-sm text-destructive sm:col-span-2">{error}</p> : null}
        <Button type="submit" disabled={pending} className="sm:col-span-2">Save expression</Button>
      </form>
    </Card>
  );
}
