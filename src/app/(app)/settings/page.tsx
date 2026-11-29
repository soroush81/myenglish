import { getViewer } from "@/lib/data/auth";
import { availableVoiceProviders, resolveVoiceProvider } from "@/lib/server-env";
import { SettingsForm } from "./settings-form";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const { profile, email } = await getViewer();
  const prefs = (profile?.conversation_preferences ?? {}) as Record<string, unknown>;
  const voice = { available: availableVoiceProviders(), current: resolveVoiceProvider(prefs.voice_provider) };
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
      <SettingsForm profile={profile} email={email} voice={voice} />
    </div>
  );
}
