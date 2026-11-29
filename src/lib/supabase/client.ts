"use client";

import { createBrowserClient } from "@supabase/ssr";
import { getPublicSupabaseConfig } from "@/lib/env";
import type { Database } from "@/lib/db/types";

export function createClient() {
  const cfg = getPublicSupabaseConfig();
  if (!cfg) throw new Error("Supabase is not configured");
  return createBrowserClient<Database>(cfg.url, cfg.key);
}
