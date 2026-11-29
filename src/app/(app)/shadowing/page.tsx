import { Mic } from "lucide-react";
import { PhaseNotice } from "@/components/shell/coming-soon";

export const metadata = { title: "Shadowing" };

export default function ShadowingPage() {
  return (
    <PhaseNotice icon={Mic} title="Shadowing" phase={4} points={[
      "Hear a reference sentence, record yourself, compare, get feedback, and repeat.",
      "Targets: American R, flap T, TH, vowels, word/sentence stress, intonation, linking, reductions.",
      "Feedback says exactly how it was measured; no invented phoneme scores.",
    ]} />
  );
}
