import "server-only";

import { ApiError, GoogleGenAI } from "@google/genai";
import { getServerConfig } from "@/lib/server-env";

/** Ephemeral tokens are a v1alpha feature of the Gemini Developer API (per the official SDK). */
const API_VERSION = "v1alpha";

let client: GoogleGenAI | null = null;
export function getGemini(): GoogleGenAI | null {
  const { geminiApiKey } = getServerConfig();
  if (!geminiApiKey) return null;
  client ??= new GoogleGenAI({ apiKey: geminiApiKey, httpOptions: { apiVersion: API_VERSION } });
  return client;
}

export type LiveModelInfo = { name: string; displayName: string | null };

/**
 * Rank models that support the Live API (bidiGenerateContent). We never hardcode an unverified model ID:
 * the list comes from the key's own model listing. Native-audio models sound most natural.
 */
export function rankLiveModels(models: { name?: string; displayName?: string; supportedActions?: string[] }[]): LiveModelInfo[] {
  const score = (n: string) => (/native-audio/.test(n) ? 4 : 0) + (/live/.test(n) ? 2 : 0) + (/flash/.test(n) ? 1 : 0) - (/exp|experimental/.test(n) ? 1 : 0);
  return models
    .filter((m) => m.name && m.supportedActions?.includes("bidiGenerateContent"))
    .map((m) => ({ name: m.name!.replace(/^models\//, ""), displayName: m.displayName ?? null }))
    .sort((a, b) => score(b.name) - score(a.name) || b.name.localeCompare(a.name, undefined, { numeric: true }));
}

let cachedModels: { at: number; models: LiveModelInfo[] } | null = null;

export async function listLiveModels(ai: GoogleGenAI): Promise<LiveModelInfo[]> {
  if (cachedModels && Date.now() - cachedModels.at < 3600_000) return cachedModels.models;
  const all: { name?: string; displayName?: string; supportedActions?: string[] }[] = [];
  const pager = await ai.models.list({ config: { pageSize: 100 } });
  for await (const m of pager) all.push(m);
  const models = rankLiveModels(all);
  cachedModels = { at: Date.now(), models };
  return models;
}

/** The pinned model (GEMINI_LIVE_MODEL) or the best Live-capable model available to this key. */
export async function resolveGeminiLiveModel(ai: GoogleGenAI): Promise<string | null> {
  const pinned = getServerConfig().geminiLiveModel;
  if (pinned) return pinned.replace(/^models\//, "");
  const models = await listLiveModels(ai);
  return models[0]?.name ?? null;
}

export function describeGeminiError(err: unknown): { status: number; code: string; message: string } {
  if (err instanceof ApiError) {
    const s = err.status;
    if (s === 400 && /API key not valid|API_KEY_INVALID/i.test(err.message))
      return { status: 502, code: "gemini_auth", message: "The Gemini API key was rejected. Check GEMINI_API_KEY." };
    if (s === 401 || s === 403)
      return { status: 502, code: "gemini_forbidden", message: "This Gemini API key can't use the Live API (check the key, or whether the API is available in your country)." };
    if (s === 404) return { status: 502, code: "gemini_model", message: "The Gemini Live model isn't available to this key. Set GEMINI_LIVE_MODEL or remove it to auto-select." };
    if (s === 429)
      return { status: 503, code: "gemini_rate_limited", message: "Gemini's free-tier limit was reached. Wait a bit (or try again tomorrow)." };
    return { status: 502, code: "gemini_unavailable", message: "Gemini is temporarily unavailable. Try again shortly." };
  }
  return { status: 500, code: "internal", message: "Something went wrong starting the session." };
}
