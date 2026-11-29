import { Play } from "lucide-react";
import { PhaseNotice } from "@/components/shell/coming-soon";

export const metadata = { title: "Daily session" };

export default function SessionPage() {
  return (
    <PhaseNotice icon={Play} title="Daily session" phase={4} points={[
      "One guided 60-minute flow: Speaking 20 → Listening 15 → Shadowing 10 → Expressions 10 → Recall 5.",
      "Real active-time tracking per block, with pause and resume; nothing is auto-completed.",
      "Ends with your daily report: mistakes, 3–5 expressions, weak areas, tomorrow's topic.",
    ]} />
  );
}
