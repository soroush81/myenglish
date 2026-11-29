import "server-only";

import { cache } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { isSupabaseConfigured } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import type { Profile } from "@/lib/db/types";

/** Data Access Layer: the single place that resolves the signed-in user. Deduped per request. */
export const getViewer = cache(async () => {
  await connection(); // always per-request, even when env is missing at build time
  if (!isSupabaseConfigured()) redirect("/setup");
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (error || !userId) redirect("/login");

  const { data: profile } = await supabase.from("profiles").select("*").eq("id", userId).maybeSingle();
  const email = typeof data.claims.email === "string" ? data.claims.email : null;
  return { supabase, userId, email, profile: profile as Profile | null };
});
