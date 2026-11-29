import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

/** Honest status for a section that a later build phase delivers. Shows no fake content. */
export function PhaseNotice({ icon: Icon, title, phase, points }: { icon: LucideIcon; title: string; phase: number; points: string[] }) {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      <Card className="items-start gap-4">
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-xl bg-accent text-accent-foreground">
            <Icon className="size-5" />
          </span>
          <Badge variant="secondary">Being built · Phase {phase}</Badge>
        </div>
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          {points.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
        <Button asChild variant="outline">
          <Link href="/dashboard">Back to today</Link>
        </Button>
      </Card>
    </div>
  );
}
