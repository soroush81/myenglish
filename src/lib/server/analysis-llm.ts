import "server-only";

import type { GoogleGenAI } from "@google/genai";
import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import { z, type ZodType } from "zod";
import { toGeminiJsonSchema } from "@/lib/analysis/json-schema";
import { ANALYSIS_SYSTEM_PROMPT } from "@/lib/analysis/prompt";
import { sessionAnalysisSchema } from "@/lib/analysis/schema";
import { describeGeminiError, getGemini } from "@/lib/server/gemini";
import { describeOpenAIError, getOpenAI } from "@/lib/server/openai";
import { getServerConfig, type VoiceProvider } from "@/lib/server-env";

export type StructuredResult<T> = {
  data: T;
  provider: VoiceProvider;
  model: string;
  usage: { inputTokens: number | null; outputTokens: number | null };
};

export class AnalysisError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Errors where trying the other provider makes sense (no credits, quota, outage, unavailable model). */
const FALLBACK_CODES = new Set([
  "openai_no_credits", "openai_rate_limited", "openai_unavailable", "openai_model", "openai_forbidden", "openai_unreachable",
  "gemini_rate_limited", "gemini_unavailable", "gemini_model", "gemini_forbidden",
]);

/**
 * Run the structured analysis on the preferred provider, falling back to the other configured provider
 * when the first fails for account/quota/availability reasons. Output is always validated with zod.
 */
export async function analyzeTranscript(prompt: string, preferred: VoiceProvider) {
  const r = await generateStructured(sessionAnalysisSchema, "session_analysis", ANALYSIS_SYSTEM_PROMPT, prompt, preferred);
  return { analysis: r.data, provider: r.provider, model: r.model, usage: r.usage };
}

export async function generateStructured<T>(
  schema: ZodType<T>,
  name: string,
  system: string,
  prompt: string,
  preferred: VoiceProvider,
): Promise<StructuredResult<T>> {
  const order: VoiceProvider[] = preferred === "gemini" ? ["gemini", "openai"] : ["openai", "gemini"];
  const configured = order.filter((p) => (p === "openai" ? getOpenAI() : getGemini()));
  if (configured.length === 0) throw new AnalysisError("no_provider", "No AI provider is configured for analysis.", 503);

  let lastError: AnalysisError | null = null;
  for (const provider of configured) {
    try {
      return provider === "openai" ? await withOpenAI(schema, name, system, prompt) : await withGemini(schema, system, prompt);
    } catch (err) {
      lastError = err instanceof AnalysisError ? err : new AnalysisError("internal", "Analysis failed.", 500);
      console.error("[analysis] provider failed", { provider, code: lastError.code });
      if (!FALLBACK_CODES.has(lastError.code)) break;
    }
  }
  throw lastError!;
}

async function withOpenAI<T>(schema: ZodType<T>, name: string, system: string, prompt: string): Promise<StructuredResult<T>> {
  const openai = getOpenAI()!;
  const model = getServerConfig().analysisModel;
  try {
    const res = await openai.responses.parse({
      model,
      instructions: system,
      input: prompt,
      text: { format: zodTextFormat(schema as never, name) },
    });
    if (!res.output_parsed) throw new AnalysisError("analysis_empty", "The analysis came back empty.", 502);
    return {
      data: schema.parse(res.output_parsed),
      provider: "openai",
      model,
      usage: { inputTokens: res.usage?.input_tokens ?? null, outputTokens: res.usage?.output_tokens ?? null },
    };
  } catch (err) {
    if (err instanceof AnalysisError) throw err;
    if (err instanceof OpenAI.APIError || err instanceof OpenAI.APIConnectionError) {
      const e = describeOpenAIError(err);
      throw new AnalysisError(e.code, e.message, e.status);
    }
    throw new AnalysisError("analysis_invalid", "The analysis didn't match the expected format.", 502);
  }
}

/** Rank text models: stable before preview/experimental; flash, then flash-lite, then pro; newest version first. */
export function rankTextModels(names: string[]): string[] {
  const usable = names
    .map((n) => n.replace(/^models\//, ""))
    .filter((n) => /^gemini/i.test(n) && !/live|audio|tts|image|embed|vision|aqa|imagen|veo|gemma|learnlm|robotics|computer|thinking/i.test(n));
  const tier = (n: string) => (/flash-lite/.test(n) ? 2 : /flash/.test(n) ? 3 : /pro/.test(n) ? 1 : 0);
  const unstable = (n: string) => (/preview|exp/.test(n) ? 1 : 0);
  return [...new Set(usable)].sort(
    (a, b) => unstable(a) - unstable(b) || tier(b) - tier(a) || b.localeCompare(a, undefined, { numeric: true }),
  );
}

let cachedCandidates: { at: number; names: string[] } | null = null;
let lastWorking: string | null = null;
/** Models that hit a quota recently: skipped until the time stored here. */
const exhaustedUntil = new Map<string, number>();

async function textCandidates(ai: GoogleGenAI): Promise<string[]> {
  const pinned = process.env.GEMINI_ANALYSIS_MODEL;
  if (pinned) return [pinned.replace(/^models\//, "")];
  if (!cachedCandidates || Date.now() - cachedCandidates.at > 3600_000) {
    const names: string[] = [];
    const pager = await ai.models.list({ config: { pageSize: 100 } });
    for await (const m of pager) if (m.name && m.supportedActions?.includes("generateContent")) names.push(m.name);
    cachedCandidates = { at: Date.now(), names: rankTextModels(names) };
  }
  if (!cachedCandidates.names.length) throw new AnalysisError("gemini_model", "No Gemini text model is available to this key.", 502);
  return cachedCandidates.names;
}

/** Best text model right now (kept for callers that only need a name). */
export async function resolveGeminiTextModel(ai: GoogleGenAI): Promise<string> {
  const names = await textCandidates(ai);
  return (lastWorking && names.includes(lastWorking) ? lastWorking : names.find((n) => (exhaustedUntil.get(n) ?? 0) < Date.now())) ?? names[0];
}

/**
 * Run a Gemini text call, moving on to the next model when one is out of free-tier quota (429) or unavailable (404).
 * Free-tier quotas differ per model (some have none), so a different model often still works.
 */
/**
 * Run a Gemini text call, moving on to the next model when one is out of free-tier quota (429) or unavailable (404).
 * Free-tier quotas differ per model (some have none), so a different model often still works.
 */
export async function withGeminiTextModel<T>(ai: GoogleGenAI, run: (model: string) => Promise<T>): Promise<{ result: T; model: string }> {
  const names = await textCandidates(ai);
  const now = Date.now();
  const ordered = [
    ...(lastWorking && names.includes(lastWorking) ? [lastWorking] : []),
    ...names.filter((n) => n !== lastWorking && (exhaustedUntil.get(n) ?? 0) < now),
  ].slice(0, 4);
  let lastErr: unknown = null;
  let sawZeroQuota = false;
  let sawDaily = false;
  for (const model of ordered.length ? ordered : names.slice(0, 1)) {
    try {
      const result = await run(model);
      lastWorking = model;
      return { result, model };
    } catch (err) {
      const status = (err as { status?: number }).status;
      const msg = String((err as Error).message ?? "");
      if (status !== 429 && status !== 404) throw err;
      lastErr = err;
      if (lastWorking === model) lastWorking = null;
      const zero = /limit:\s*0\b/.test(msg);
      const daily = /per ?day|PerDay|daily/i.test(msg);
      sawZeroQuota ||= zero;
      sawDaily ||= daily;
      exhaustedUntil.set(model, now + (status === 404 || zero || daily ? 6 * 3600_000 : 60_000));
      console.warn("[gemini] text model unavailable, trying next", { model, status, zero, daily });
    }
  }
  if ((lastErr as { status?: number })?.status === 429) {
    throw new AnalysisError(
      "gemini_rate_limited",
      sawZeroQuota && !sawDaily
        ? "None of the Gemini text models tried are included in your free tier. Set GEMINI_ANALYSIS_MODEL to a free-tier model, or enable billing in Google AI Studio."
        : sawDaily
          ? "Gemini's daily free limit for text features is used up. It resets daily (midnight Pacific time)."
          : "Gemini's per-minute free limit was hit. Wait a minute and try again.",
      503,
    );
  }
  throw lastErr;
}

async function withGemini<T>(schema: ZodType<T>, system: string, prompt: string): Promise<StructuredResult<T>> {
  const ai = getGemini()!;
  const jsonSchema = toGeminiJsonSchema(z.toJSONSchema(schema));
  try {
    const { result, model } = await withGeminiTextModel(ai, async (model) => {
      const call = async (structured: boolean, extra = "") =>
        ai.models.generateContent({
          model,
          contents: [{ role: "user", parts: [{ text: prompt + extra }] }],
          config: {
            systemInstruction: system,
            responseMimeType: "application/json",
            ...(structured ? { responseJsonSchema: jsonSchema } : {}),
            temperature: 0.3,
          },
        });
      let res;
      try {
        res = await call(true);
      } catch (err) {
        // If the schema feature is rejected, fall back to plain JSON mode with the schema in the prompt.
        if ((err as { status?: number }).status !== 400 || /API key/i.test(String((err as Error).message))) throw err;
        res = await call(false, `\n\nReturn ONLY JSON matching this JSON Schema:\n${JSON.stringify(jsonSchema)}`);
      }
      let parsed = safeParse(schema, res.text);
      if (!parsed.success) {
        // One repair attempt with the validation errors.
        res = await call(true, `\n\nYour previous answer failed validation: ${parsed.error.slice(0, 800)}. Return corrected JSON only.`);
        parsed = safeParse(schema, res.text);
      }
      if (!parsed.success) throw new AnalysisError("analysis_invalid", "The analysis didn't match the expected format.", 502);
      return { data: parsed.data, usage: res.usageMetadata };
    });
    return {
      data: result.data,
      provider: "gemini",
      model,
      usage: { inputTokens: result.usage?.promptTokenCount ?? null, outputTokens: result.usage?.candidatesTokenCount ?? null },
    };
  } catch (err) {
    if (err instanceof AnalysisError) throw err;
    const e = describeGeminiError(err);
    throw new AnalysisError(e.code, e.message, e.status);
  }
}

function safeParse<T>(schema: ZodType<T>, text: string | undefined): { success: true; data: T } | { success: false; error: string } {
  try {
    const r = schema.safeParse(JSON.parse(text ?? ""));
    return r.success ? { success: true, data: r.data } : { success: false, error: JSON.stringify(r.error.issues.slice(0, 5)) };
  } catch {
    return { success: false, error: "not valid JSON" };
  }
}
