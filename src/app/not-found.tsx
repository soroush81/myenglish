import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center px-4">
      <div className="flex max-w-sm flex-col items-center gap-3 text-center">
        <p className="text-5xl font-semibold text-primary">404</p>
        <h1 className="text-xl font-semibold">Page not found</h1>
        <p className="text-sm text-muted-foreground">That page doesn&apos;t exist (or that conversation isn&apos;t yours).</p>
        <Button asChild>
          <Link href="/dashboard">Back to today</Link>
        </Button>
      </div>
    </main>
  );
}
