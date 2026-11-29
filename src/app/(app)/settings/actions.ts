"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getViewer } from "@/lib/data/auth";

export type SettingsState = { ok?: boolean; error?: string };

const schema = z.object({
  display_name: z.string().trim().max(60).transform((s) => (s === "" ? null : s)),
  timezone: z.string().trim().min(1).max(64).refine(isValidTimeZone, "Unknown timezone."),
  persian_support_level: z.coerce.number().int().min(0).max(3),
  daily_goal_minutes: z.coerce.number().int().min(10).max(240),
  audio_retention_consent: z.preprocess((v) => v === "on", z.boolean()),
});

export async function saveSettings(_prev: SettingsState, formData: FormData): Promise<SettingsState> {
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid settings." };
  const { supabase, userId, profile } = await getViewer();

  const consent = parsed.data.audio_retention_consent;
  const { error } = await supabase
    .from("profiles")
    .update({
      ...parsed.data,
      // Record when consent was given; clear it when withdrawn.
      audio_consent_at: consent ? (profile?.audio_consent_at ?? new Date().toISOString()) : null,
    })
    .eq("id", userId);
  if (error) return { error: "Couldn't save settings. Please try again." };
  revalidatePath("/", "layout");
  return { ok: true };
}

function isValidTimeZone(tz: string) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}
