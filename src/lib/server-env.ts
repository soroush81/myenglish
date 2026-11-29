import "server-only";

/** Defaults are only starting points: /api/health verifies them against the providers at runtime. */
export const DEFAULT_LIVE_MODEL = "gpt-live-1.1";
export const DEFAULT_ANALYSIS_MODEL = "gpt-5.5";
export const DEFAULT_VOICE = "marin";

export type VoiceProvider = "openai" | "gemini";

export type SetupItem = {
  name: string;
  configured: boolean;
  required: boolean;
  purpose: string;
};

export function getServerConfig() {
  return {
    openaiApiKey: process.env.OPENAI_API_KEY || null,
    liveModel: process.env.OPENAI_LIVE_MODEL || DEFAULT_LIVE_MODEL,
    analysisModel: process.env.OPENAI_ANALYSIS_MODEL || DEFAULT_ANALYSIS_MODEL,
    voice: process.env.OPENAI_LIVE_VOICE || DEFAULT_VOICE,
    geminiApiKey: process.env.GEMINI_API_KEY || null,
    /** Optional pin; otherwise the server picks a Live-capable model from the key's model list. */
    geminiLiveModel: process.env.GEMINI_LIVE_MODEL || null,
    geminiVoice: process.env.GEMINI_LIVE_VOICE || null,
    maxVoiceSessionsPerDay: intEnv("MAX_VOICE_SESSIONS_PER_DAY", 12),
    maxVoiceMinutesPerDay: intEnv("MAX_VOICE_MINUTES_PER_DAY", 90),
    maxVoiceSessionMinutes: intEnv("MAX_VOICE_SESSION_MINUTES", 25),
    dailyCostLimitUsd: numEnv("DAILY_COST_LIMIT_USD", 5),
  };
}

/** Voice providers with credentials configured on the server. */
export function availableVoiceProviders(): VoiceProvider[] {
  const cfg = getServerConfig();
  const list: VoiceProvider[] = [];
  if (cfg.openaiApiKey) list.push("openai");
  if (cfg.geminiApiKey) list.push("gemini");
  return list;
}

/**
 * Which voice provider to use: the learner's preference when it's configured, otherwise
 * VOICE_PROVIDER, otherwise whichever key exists (OpenAI first).
 */
export function resolveVoiceProvider(preference?: unknown): VoiceProvider | null {
  const available = availableVoiceProviders();
  if (available.length === 0) return null;
  const wanted = [preference, process.env.VOICE_PROVIDER];
  for (const w of wanted) {
    if ((w === "openai" || w === "gemini") && available.includes(w)) return w;
  }
  return available[0];
}

export function getSetupStatus(): SetupItem[] {
  const has = (k: string) => Boolean(process.env[k]);
  return [
    {
      name: "NEXT_PUBLIC_SUPABASE_URL",
      configured: has("NEXT_PUBLIC_SUPABASE_URL"),
      required: true,
      purpose: "Your Supabase project URL (auth + database).",
    },
    {
      name: "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
      configured: has("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY") || has("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
      required: true,
      purpose: "Supabase publishable (or legacy anon) key. Public by design; RLS protects your data.",
    },
    {
      name: "GEMINI_API_KEY",
      configured: has("GEMINI_API_KEY"),
      required: false,
      purpose: "Server-only. Free-tier voice conversations with Gemini Live (aistudio.google.com). Needs this or OPENAI_API_KEY.",
    },
    {
      name: "OPENAI_API_KEY",
      configured: has("OPENAI_API_KEY"),
      required: false,
      purpose: "Server-only, paid. Voice conversations with GPT-Live and post-session analysis. Needs this or GEMINI_API_KEY.",
    },
  ];
}

function intEnv(key: string, fallback: number): number {
  const n = Number.parseInt(process.env[key] ?? "", 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function numEnv(key: string, fallback: number): number {
  const n = Number.parseFloat(process.env[key] ?? "");
  return Number.isFinite(n) && n > 0 ? n : fallback;
}
