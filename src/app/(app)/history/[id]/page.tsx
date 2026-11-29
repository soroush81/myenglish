import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SessionFeedback } from "@/components/feedback/session-feedback";
import { Card, CardTitle } from "@/components/ui/card";
import { getViewer } from "@/lib/data/auth";
import { UUID_RE } from "@/lib/server/request";
import { cn, formatDuration } from "@/lib/utils";
import { topicById } from "@/lib/voice/topics";

export const metadata = { title: "Conversation" };

export default async function HistoryDetailPage({ params }: PageProps<"/history/[id]">) {
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const { supabase, userId } = await getViewer();
  const [{ data: session }, { data: turns }] = await Promise.all([
    supabase
      .from("learning_sessions")
      .select("id, created_at, topic, active_seconds, status, voice_provider")
      .eq("id", id)
      .eq("user_id", userId)
      .maybeSingle(),
    supabase.from("conversation_turns").select("turn_index, speaker, text").eq("session_id", id).order("turn_index"),
  ]);
  if (!session) notFound();

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link href="/history" className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" /> History
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">{topicById(session.topic)?.category ?? "Conversation"}</h1>
        <p className="text-sm text-muted-foreground">
          {new Date(session.created_at).toLocaleString("en-US", { dateStyle: "full", timeStyle: "short" })} · {formatDuration(session.active_seconds)}
        </p>
      </div>

      {session.status === "completed" ? (
        <section aria-labelledby="fb" className="flex flex-col gap-3">
          <h2 id="fb" className="text-lg font-semibold">Alex&apos;s feedback</h2>
          <SessionFeedback sessionId={session.id} />
        </section>
      ) : null}

      <Card>
        <CardTitle>Transcript</CardTitle>
        {turns && turns.length ? (
          <ol className="flex flex-col gap-2" aria-label="Conversation transcript">
            {turns.map((t) => (
              <li
                key={t.turn_index}
                className={cn(
                  "max-w-[88%] rounded-2xl px-3 py-2 text-sm",
                  t.speaker === "coach" ? "self-start rounded-bl-sm bg-muted" : "self-end rounded-br-sm bg-primary text-primary-foreground",
                )}
              >
                <span className="sr-only">{t.speaker === "coach" ? "Alex: " : "You: "}</span>
                {t.text}
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-muted-foreground">No transcript was saved for this conversation.</p>
        )}
      </Card>
    </div>
  );
}
