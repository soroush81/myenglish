import Link from "next/link";
import { ExpressionsPractice } from "@/components/vocabulary/expressions-practice";
import { Library } from "@/components/vocabulary/library";
import { ReviewSession } from "@/components/vocabulary/review-session";
import { getVocabularyPageData } from "@/lib/data/vocabulary";
import { cn } from "@/lib/utils";

export const metadata = { title: "Vocabulary" };

const TABS = [
  { mode: "library", label: "Library" },
  { mode: "review", label: "Review" },
  { mode: "expressions", label: "Expressions" },
] as const;

export default async function VocabularyPage({ searchParams }: PageProps<"/vocabulary">) {
  const sp = await searchParams;
  const mode = TABS.some((t) => t.mode === sp.mode) ? (sp.mode as (typeof TABS)[number]["mode"]) : "library";
  const data = await getVocabularyPageData();

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Expression library</h1>
        <p className="text-sm text-muted-foreground">
          {data.library.length} expressions · {data.dueCount} due now · {data.upcomingCount} scheduled later
        </p>
      </div>

      <nav aria-label="Vocabulary sections" className="flex gap-1 rounded-xl bg-muted p-1">
        {TABS.map((t) => (
          <Link
            key={t.mode}
            href={t.mode === "library" ? "/vocabulary" : `/vocabulary?mode=${t.mode}`}
            aria-current={mode === t.mode ? "page" : undefined}
            className={cn(
              "flex-1 rounded-lg px-3 py-2 text-center text-sm font-medium text-muted-foreground transition-colors",
              mode === t.mode && "bg-card text-foreground shadow-xs",
            )}
          >
            {t.label}
            {t.mode === "review" && data.dueCount > 0 ? ` (${data.dueCount})` : ""}
          </Link>
        ))}
      </nav>

      {mode === "review" ? (
        <ReviewSession cards={data.queue} persianSupport={data.persianSupport} />
      ) : mode === "expressions" ? (
        <ExpressionsPractice items={data.library} persianSupport={data.persianSupport} />
      ) : (
        <Library items={data.library} persianSupport={data.persianSupport} />
      )}
    </div>
  );
}
