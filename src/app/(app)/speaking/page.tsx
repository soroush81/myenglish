import { MessagesSquare } from "lucide-react";
import { PhaseNotice } from "@/components/shell/coming-soon";

export const metadata = { title: "Speaking" };

export default function SpeakingPage() {
  return (
    <PhaseNotice icon={MessagesSquare} title="Speaking with Alex" phase={2} points={[
      "Live voice conversation over WebRTC with GPT-Live: speak naturally, interrupt anytime.",
      "Mic, connection, listening and speaking indicators; mute; end; automatic reconnect.",
      "Collapsible live transcript; a full feedback report after each conversation (Phase 3).",
    ]} />
  );
}
