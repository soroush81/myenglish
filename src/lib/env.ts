/**
 * Environment access. Public values (NEXT_PUBLIC_*) are safe in the browser.
 * Server-only secrets are read exclusively in `server-env.ts`, which imports "server-only".
 */

export function getPublicSupabaseConfig(): { url: string; key: string } | null {
  const url = normalizeSupabaseUrl(process.env.NEXT_PUBLIC_SUPABASE_URL);
  // New Supabase projects issue a "publishable" key; older ones an "anon" key. Both are public by design.
  const key = (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)?.trim();
  if (!url || !key) return null;
  return { url, key };
}

export function isSupabaseConfigured(): boolean {
  return getPublicSupabaseConfig() !== null;
}

/**
 * Supabase clients need the bare project origin (https://<ref>.supabase.co). The dashboard often shows
 * the REST endpoint (…/rest/v1/), which makes every auth call fail with "Invalid path specified in request URL".
 * Accept those forms (and stray whitespace / trailing slashes) and reduce them to the origin.
 */
export function normalizeSupabaseUrl(raw: string | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;
  try {
    const u = new URL(value.includes("://") ? value : `https://${value}`);
    const path = u.pathname.replace(/\/+$/, "").replace(/\/(rest|auth)\/v1$/, "");
    return `${u.protocol}//${u.host}${path}`;
  } catch {
    return null;
  }
}
