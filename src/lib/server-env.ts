import "server-only";

/** Defaults are only starting points: /api/health verifies them against GET /v1/models at runtime. */
export const DEFAULT_LIVE_MODEL = "gpt-live-1.1";
export const DEFAULT_ANALYSIS_MODEL = "gpt-5.5";
export const DEFAULT_VOICE = "marin";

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
    maxVoiceSessionsPerDay: intEnv("MAX_VOICE_SESSIONS_PER_DAY", 12),
    maxVoiceMinutesPerDay: intEnv("MAX_VOICE_MINUTES_PER_DAY", 90),
    maxVoiceSessionMinutes: intEnv("MAX_VOICE_SESSION_MINUTES", 25),
    dailyCostLimitUsd: numEnv("DAILY_COST_LIMIT_USD", 5),
  };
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
      name: "OPENAI_API_KEY",
      configured: has("OPENAI_API_KEY"),
      required: true,
      purpose: "Server-only. Live voice conversations (GPT-Live) and post-session analysis.",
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
