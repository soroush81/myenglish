import { LineChart } from "lucide-react";
import { PhaseNotice } from "@/components/shell/coming-soon";

export const metadata = { title: "Progress" };

export default function ProgressPage() {
  return (
    <PhaseNotice icon={LineChart} title="Progress" phase={5} points={[
      "Eight independent skill tracks: fluency, listening, pronunciation, vocabulary activation, grammar, naturalness, response speed, consistency.",
      "Weekly and monthly reports, mistake frequency, retention and study time, from real assessments only.",
      "Shows \"insufficient data\" until there's enough evidence; never auto-promotes your level.",
    ]} />
  );
}
