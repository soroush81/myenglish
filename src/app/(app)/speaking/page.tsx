import { ConversationScreen } from "@/components/voice/conversation-screen";
import { getViewer } from "@/lib/data/auth";
import { getServerConfig } from "@/lib/server-env";

export const metadata = { title: "Speaking" };

export default async function SpeakingPage({ searchParams }: PageProps<"/speaking">) {
  await getViewer(); // auth gate + per-request rendering
  const sp = await searchParams;
  const demo = sp.demo === "1";
  const openaiConfigured = Boolean(getServerConfig().openaiApiKey);
  // key: switching between live and demo creates a fresh conversation controller.
  return <ConversationScreen key={demo ? "demo" : "live"} mode={demo ? "demo" : "live"} openaiConfigured={openaiConfigured} />;
}
