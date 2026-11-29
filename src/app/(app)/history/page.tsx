import { History } from "lucide-react";
import { PhaseNotice } from "@/components/shell/coming-soon";

export const metadata = { title: "History" };

export default function HistoryPage() {
  return (
    <PhaseNotice icon={History} title="History" phase={3} points={[
      "Every past session with its transcript, feedback report and corrected mistakes.",
    ]} />
  );
}
