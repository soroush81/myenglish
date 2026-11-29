import { Headphones } from "lucide-react";
import Link from "next/link";
import { DailyReport } from "@/components/session/daily-report";
import { DailyRunner } from "@/components/session/daily-runner";
import { ShadowingPractice } from "@/components/shadowing/shadowing-practice";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ExpressionsPractice } from "@/components/vocabulary/expressions-practice";
import { ReviewSession } from "@/components/vocabulary/review-session";
import { ConversationScreen } from "@/components/voice/conversation-screen";
import { getViewer } from "@/lib/data/auth";
import { getDailyData } from "@/lib/data/daily";
import { getVocabularyPageData } from "@/lib/data/vocabulary";
import { nextBlock } from "@/lib/learning/curriculum";
import { resolveVoiceProvider } from "@/lib/server-env";

export const metadata = { title: "Daily session" };

const BLOCKS = ["speaking", "listening", "shadowing", "expressions", "recall", "report"] as const;

export default async function SessionPage({ searchParams }: PageProps<"/session">) {
  const sp = await searchParams;
  const [{ profile }, daily] = await Promise.all([getViewer(), getDailyData()]);
  const requested = BLOCKS.find((b) => b === sp.block);
  const current = requested ?? nextBlock(daily.blocks)?.activity ?? "report";

  let content: React.ReactNode;
  let pausable = false;
  if (current === "speaking") {
    const prefs = (profile?.conversation_preferences ?? {}) as Record<string, unknown>;
    const mode = resolveVoiceProvider(prefs.voice_provider);
    content = <ConversationScreen key={mode ?? "none"} mode={mode} />;
  } else if (current === "expressions" || current === "recall") {
    const vocab = await getVocabularyPageData();
    pausable = true;
    content =
      current === "expressions" ? (
        <ExpressionsPractice items={vocab.library} persianSupport={vocab.persianSupport} />
      ) : (
        <ReviewSession cards={vocab.queue} persianSupport={vocab.persianSupport} />
      );
  } else if (current === "shadowing") {
    pausable = true;
    content = <ShadowingPractice />;
  } else if (current === "listening") {
    const Icon = Headphones;
    content = (
      <Card className="items-center gap-4 py-10 text-center">
        <Icon className="size-8 text-muted-foreground" />
        <p className="font-medium">Listening Lab arrives in the next update</p>
        <p className="max-w-sm text-sm text-muted-foreground">
          This block isn&apos;t available yet, so it can&apos;t be completed today. It won&apos;t be marked done; move on to the next block.
        </p>
        <Button asChild variant="outline">
          <Link href="/session?block=shadowing">Go to Shadowing</Link>
        </Button>
      </Card>
    );
  } else {
    content = <DailyReport report={daily.report} totalSeconds={daily.totalSeconds} />;
  }

  return (
    <DailyRunner
      blocks={daily.blocks.map((b) => ({ activity: b.activity, label: b.label, minutes: b.minutes, doneSeconds: b.doneSeconds, complete: b.complete }))}
      current={current}
      totalSeconds={daily.totalSeconds}
      goalSeconds={daily.goalSeconds}
      pausable={pausable}
    >
      {content}
    </DailyRunner>
  );
}
