import "server-only";

import { NextResponse } from "next/server";
import { isSupabaseConfigured } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

/** Resolve the signed-in user for an API route, or a ready-to-return error response. */
export async function requireUser() {
  if (!isSupabaseConfigured()) {
    return { error: jsonError(503, "supabase_not_configured", "Supabase isn't configured yet. Open /setup.") } as const;
  }
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) return { error: jsonError(401, "unauthorized", "Your session expired. Please sign in again.") } as const;
  return { supabase, userId } as const;
}

export function jsonError(status: number, code: string, message: string, headers?: Record<string, string>) {
  return NextResponse.json({ error: { code, message } }, { status, headers });
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
