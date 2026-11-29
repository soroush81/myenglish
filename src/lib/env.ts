/**
 * Environment access. Public values (NEXT_PUBLIC_*) are safe in the browser.
 * Server-only secrets are read exclusively in `server-env.ts`, which imports "server-only".
 */

export function getPublicSupabaseConfig(): { url: string; key: string } | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  // New Supabase projects issue a "publishable" key; older ones an "anon" key. Both are public by design.
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return { url, key };
}

export function isSupabaseConfigured(): boolean {
  return getPublicSupabaseConfig() !== null;
}
