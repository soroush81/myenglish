import { ConversationScreen } from "@/components/voice/conversation-screen";
import { getViewer } from "@/lib/data/auth";
import { resolveVoiceProvider } from "@/lib/server-env";

export const metadata = { title: "Speaking" };

export default async function SpeakingPage({ searchParams }: PageProps<"/speaking">) {
  const { profile } = await getViewer(); // auth gate + per-request rendering
  const sp = await searchParams;
  const prefs = (profile?.conversation_preferences ?? {}) as Record<string, unknown>;
  const mode = sp.demo === "1" ? "demo" : resolveVoiceProvider(prefs.voice_provider);
  // key: switching provider/demo creates a fresh conversation controller.
  return <ConversationScreen key={mode ?? "none"} mode={mode} />;
}
