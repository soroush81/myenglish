/**
 * Read an API response safely. Platform errors (timeouts, crashes) come back as HTML/text, not JSON;
 * parsing those directly produces cryptic browser errors like Safari's "The string did not match the expected pattern".
 */
export async function readJson<T = Record<string, unknown>>(res: Response): Promise<{ ok: boolean; status: number; body: T | null; message: string | null }> {
  let body: T | null = null;
  try {
    body = (await res.json()) as T;
  } catch {
    body = null;
  }
  const apiMessage = (body as { error?: { message?: string } } | null)?.error?.message ?? null;
  let message: string | null = null;
  if (!res.ok || body === null) {
    message =
      apiMessage ??
      (res.status === 504 || res.status === 408
        ? "That took too long and timed out. Please try again."
        : res.status >= 500
          ? `The server had a problem (${res.status}). Please try again.`
          : res.status === 401
            ? "Your session expired. Please sign in again."
            : `Unexpected response (${res.status}).`);
  }
  return { ok: res.ok && body !== null, status: res.status, body, message };
}
