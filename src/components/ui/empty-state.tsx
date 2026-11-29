import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Honest placeholder for "no data yet". Never substitute invented numbers. */
export function EmptyState({ icon, title, children, className }: { icon?: ReactNode; title: string; children?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center gap-1.5 rounded-lg border border-dashed px-4 py-6 text-center", className)}>
      {icon ? <div className="text-muted-foreground [&_svg]:size-5">{icon}</div> : null}
      <p className="text-sm font-medium">{title}</p>
      {children ? <div className="text-xs text-muted-foreground">{children}</div> : null}
    </div>
  );
}
