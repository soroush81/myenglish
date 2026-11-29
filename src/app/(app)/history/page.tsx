import { ChevronRight, History as HistoryIcon, Repeat } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { getViewer } from "@/lib/data/auth";
import { formatDuration } from "@/lib/utils";
import { topicById } from "@/lib/voice/topics";

export const metadata = { title: "History" };

export default async function HistoryPage() {
  const { supabase, userId } = await getViewer();
  const [{ data: sessions }, { data: feedback }, { data: recurring }] = await Promise.all([
    supabase
      .from("learning_sessions")
      .select("id, session_date, created_at, topic, active_seconds, status, voice_provider")
      .eq("user_id", userId)
      .eq("status", "completed")
      .order("created_at", { ascending: false })
      .limit(60),
    supabase.from("session_feedback").select("session_id, summary").eq("user_id", userId).order("created_at", { ascending: false }).limit(60),
    supabase
      .from("mistakes")
      .select("id, original_text, corrected_text, occurrences, pattern_key")
      .eq("user_id", userId)
      .is("resolved_at", null)
      .gte("occurrences", 2)
      .order("occurrences", { ascending: false })
      .limit(5),
  ]);
  const summaries = new Map((feedback ?? []).map((f) => [f.session_id, f.summary]));

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">History</h1>

      {recurring && recurring.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Recurring mistakes</CardTitle>
            <Repeat className="size-4 text-muted-foreground" />
          </CardHeader>
          <ul className="flex flex-col gap-2">
            {recurring.map((m) => (
              <li key={m.id} className="flex flex-wrap items-baseline gap-x-2 text-sm">
                <Badge variant="destructive">×{m.occurrences}</Badge>
                <span className="text-muted-foreground line-through">{m.original_text}</span>
                <span>→ {m.corrected_text}</span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Card className="gap-0 p-0">
        {!sessions || sessions.length === 0 ? (
          <div className="p-5">
            <EmptyState icon={<HistoryIcon />} title="No conversations yet">
              Finished conversations appear here with their transcript and Alex&apos;s feedback.
            </EmptyState>
          </div>
        ) : (
          <ul className="divide-y">
            {sessions.map((s) => {
              const summary = summaries.get(s.id);
              return (
                <li key={s.id}>
                  <Link href={`/history/${s.id}`} className="flex items-center gap-4 p-4 transition-colors hover:bg-accent/50">
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-medium">
                          {new Date(s.created_at).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}
                        </span>
                        <span className="text-muted-foreground">{topicById(s.topic)?.category ?? "Conversation"}</span>
                        <span className="text-muted-foreground">· {formatDuration(s.active_seconds)}</span>
                        {summary ? <Badge variant="success">Feedback</Badge> : <Badge variant="outline">No feedback yet</Badge>}
                      </div>
                      {summary ? <p className="line-clamp-2 text-sm text-muted-foreground">{summary}</p> : null}
                    </div>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
