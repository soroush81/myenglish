import { getViewer } from "@/lib/data/auth";
import { SettingsForm } from "./settings-form";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const { profile, email } = await getViewer();
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
      <SettingsForm profile={profile} email={email} />
    </div>
  );
}
