import "server-only";

import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getPublicSupabaseConfig } from "@/lib/env";
import type { Database } from "@/lib/db/types";

/** Request-scoped Supabase client acting as the signed-in user (RLS applies). */
export async function createClient() {
  // Read cookies first: this marks the route as dynamic (per-request), never prerendered.
  const cookieStore = await cookies();
  const cfg = getPublicSupabaseConfig();
  if (!cfg) throw new Error("Supabase is not configured");
  return createServerClient<Database>(cfg.url, cfg.key, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Called from a Server Component: cookies are read-only there. proxy.ts refreshes sessions.
        }
      },
    },
  });
}

export type ServerSupabase = Awaited<ReturnType<typeof createClient>>;
