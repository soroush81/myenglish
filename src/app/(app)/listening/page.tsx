import { Headphones } from "lucide-react";
import { PhaseNotice } from "@/components/shell/coming-soon";

export const metadata = { title: "Listening Lab" };

export default function ListeningPage() {
  return (
    <PhaseNotice icon={Headphones} title="Listening Lab" phase={4} points={[
      "Five levels, from clear conversational English to fast podcasts, debates and humor.",
      "Openly licensed, attributed recordings only; synthetic audio is always labeled.",
      "Replay, slow down, sentence-by-sentence mode, transcript toggle, comprehension questions.",
      "Diagnoses whether misses come from vocabulary, connected speech or speed.",
    ]} />
  );
}
