"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { Profile } from "@/lib/db/types";
import { saveSettings, type SettingsState } from "./actions";

const SUPPORT_LEVELS = [
  { value: 0, label: "English only" },
  { value: 1, label: "Persian for hard grammar only" },
  { value: 2, label: "Persian for difficult concepts" },
  { value: 3, label: "Generous Persian explanations" },
];

const PROVIDER_LABEL = { gemini: "Gemini Live (Google, free tier)", openai: "GPT-Live (OpenAI, paid)" } as const;

export function SettingsForm({
  profile,
  email,
  voice,
}: {
  profile: Profile | null;
  email: string | null;
  voice: { available: ("openai" | "gemini")[]; current: "openai" | "gemini" | null };
}) {
  const [state, action, pending] = useActionState<SettingsState, FormData>(saveSettings, {});
  return (
    <form action={action} className="flex flex-col gap-4">
      <Card>
        <CardTitle>Profile</CardTitle>
        {email ? <CardDescription>Signed in as {email}</CardDescription> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <Label htmlFor="display_name">What should Alex call you?</Label>
            <Input id="display_name" name="display_name" defaultValue={profile?.display_name ?? ""} maxLength={60} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="timezone">Timezone</Label>
            <Input id="timezone" name="timezone" defaultValue={profile?.timezone ?? "UTC"} placeholder="Europe/Amsterdam" />
          </div>
        </div>
      </Card>

      <Card>
        <CardTitle>Learning</CardTitle>
        <CardDescription>
          Level: {profile?.current_level ?? "B2"} → target {profile?.target_level ?? "C1"}. Your level only changes on the basis
          of assessments, never study time.
        </CardDescription>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <Label htmlFor="persian_support_level">Persian support</Label>
            <select
              id="persian_support_level"
              name="persian_support_level"
              defaultValue={profile?.persian_support_level ?? 2}
              className="h-10 rounded-lg border bg-card px-3 text-sm"
            >
              {SUPPORT_LEVELS.map((l) => (
                <option key={l.value} value={l.value}>{l.label}</option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="daily_goal_minutes">Daily goal (minutes)</Label>
            <Input id="daily_goal_minutes" name="daily_goal_minutes" type="number" min={10} max={240} defaultValue={profile?.daily_goal_minutes ?? 60} />
          </div>
        </div>
      </Card>

      <Card>
        <CardTitle>Voice engine</CardTitle>
        {voice.available.length === 0 ? (
          <CardDescription>No voice provider is configured yet. Add GEMINI_API_KEY or OPENAI_API_KEY on the server.</CardDescription>
        ) : voice.available.length === 1 ? (
          <CardDescription>Using {PROVIDER_LABEL[voice.available[0]]}. Add the other provider&apos;s key to be able to switch.</CardDescription>
        ) : (
          <div className="flex flex-col gap-2">
            <Label htmlFor="voice_provider">Who powers Alex&apos;s voice?</Label>
            <select id="voice_provider" name="voice_provider" defaultValue={voice.current ?? undefined} className="h-10 rounded-lg border bg-card px-3 text-sm">
              {voice.available.map((p) => (
                <option key={p} value={p}>{PROVIDER_LABEL[p]}</option>
              ))}
            </select>
            <p className="text-xs text-muted-foreground">On Gemini&apos;s free tier, Google may use conversations to improve its products.</p>
          </div>
        )}
      </Card>

      <Card>
        <CardTitle>Privacy</CardTitle>
        <div className="flex items-start justify-between gap-4">
          <div className="flex flex-col gap-1">
            <Label htmlFor="audio_retention_consent">Keep my voice recordings</Label>
            <p className="text-sm text-muted-foreground">
              Off by default. When off, only transcripts and learning summaries are saved; your audio is never stored.
              Saving recordings for later replay isn&apos;t built yet, so audio is never stored either way; this records your preference. You can turn it off any time.
            </p>
          </div>
          <Switch id="audio_retention_consent" name="audio_retention_consent" defaultChecked={profile?.audio_retention_consent ?? false} />
        </div>
      </Card>

      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save settings"}</Button>
        {state.ok ? <span role="status" className="text-sm text-success">Saved.</span> : null}
        {state.error ? <span role="alert" className="text-sm text-destructive">{state.error}</span> : null}
      </div>
    </form>
  );
}
