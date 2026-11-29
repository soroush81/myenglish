import { ShadowingPractice } from "@/components/shadowing/shadowing-practice";
import { getViewer } from "@/lib/data/auth";

export const metadata = { title: "Shadowing" };

export default async function ShadowingPage() {
  await getViewer();
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Shadowing</h1>
        <p className="text-sm text-muted-foreground">Hear it, repeat it, record it, compare, and repeat. Your recordings are never stored.</p>
      </div>
      <ShadowingPractice />
    </div>
  );
}
