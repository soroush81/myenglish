import { NextResponse } from "next/server";
import { isSupabaseConfigured } from "@/lib/env";
import { getOpenAI } from "@/lib/server/openai";
import { requireUser } from "@/lib/server/request";
import { getServerConfig } from "@/lib/server-env";

export const runtime = "nodejs";

/**
 * GET /api/health: which integrations are configured (booleans only, no secrets).
 * GET /api/health?check=models (signed in): verifies the configured models exist for this API key
 * via GET /v1/models/{id}, so model names are never assumed.
 */
export async function GET(request: Request) {
  const cfg = getServerConfig();
  const base = {
    supabase: isSupabaseConfigured(),
    openai: Boolean(cfg.openaiApiKey),
    liveModel: cfg.liveModel,
    analysisModel: cfg.analysisModel,
  };
  if (new URL(request.url).searchParams.get("check") !== "models") {
    return NextResponse.json(base, { headers: { "Cache-Control": "no-store" } });
  }

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const openai = getOpenAI();
  if (!openai) return NextResponse.json({ ...base, models: null });

  const check = async (id: string) => {
    try {
      await openai.models.retrieve(id);
      return { id, available: true as const };
    } catch (e) {
      return { id, available: false as const, status: (e as { status?: number }).status ?? null };
    }
  };
  const [live, analysis] = await Promise.all([check(cfg.liveModel), check(cfg.analysisModel)]);
  return NextResponse.json({ ...base, models: { live, analysis } }, { headers: { "Cache-Control": "no-store" } });
}
