import { NextResponse } from "next/server";
import { isSupabaseConfigured } from "@/lib/env";
import { resolveGeminiTextModel } from "@/lib/server/analysis-llm";
import { describeGeminiError, getGemini, listLiveModels, resolveGeminiLiveModel } from "@/lib/server/gemini";
import { getOpenAI } from "@/lib/server/openai";
import { requireUser } from "@/lib/server/request";
import { availableVoiceProviders, getServerConfig } from "@/lib/server-env";

export const runtime = "nodejs";

/**
 * GET /api/health: which integrations are configured (booleans only, no secrets).
 * GET /api/health?check=models (signed in): verifies model availability for each configured key,
 * so model names are never assumed.
 */
export async function GET(request: Request) {
  const cfg = getServerConfig();
  const base = {
    supabase: isSupabaseConfigured(),
    openai: Boolean(cfg.openaiApiKey),
    gemini: Boolean(cfg.geminiApiKey),
    voiceProviders: availableVoiceProviders(),
  };
  if (new URL(request.url).searchParams.get("check") !== "models") {
    return NextResponse.json(base, { headers: { "Cache-Control": "no-store" } });
  }

  const auth = await requireUser();
  if ("error" in auth) return auth.error;

  const result: Record<string, unknown> = { ...base };

  const openai = getOpenAI();
  if (openai) {
    const check = async (id: string) => {
      try {
        await openai.models.retrieve(id);
        return { id, available: true as const };
      } catch (e) {
        return { id, available: false as const, status: (e as { status?: number }).status ?? null };
      }
    };
    const [live, analysis] = await Promise.all([check(cfg.liveModel), check(cfg.analysisModel)]);
    result.openaiModels = { live, analysis };
  }

  const gemini = getGemini();
  if (gemini) {
    try {
      const [selected, candidates] = await Promise.all([resolveGeminiLiveModel(gemini), listLiveModels(gemini)]);
      result.geminiModels = {
        selected,
        pinned: Boolean(cfg.geminiLiveModel),
        liveCapable: candidates.map((m) => m.name),
        textModel: await resolveGeminiTextModel(gemini).catch(() => null),
      };
    } catch (e) {
      result.geminiModels = { error: describeGeminiError(e).message };
    }
  }

  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}
