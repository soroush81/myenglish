import OpenAI from "openai";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionAnalysis } from "@/lib/analysis/schema";

const valid: SessionAnalysis = {
  summary: "s", practiced: [], sentence_complexity: "mixed", mistakes: [], expressions: [], repetitive_expressions: [],
  strengths: [], weak_areas: [], memory: [], tomorrow_topic: "t", coach_note: "n",
  scores: Object.fromEntries(["fluency", "grammar_accuracy", "vocabulary_range", "naturalness", "coherence", "elaboration"].map((k) => [k, { score: 60, rationale: "r" }])) as SessionAnalysis["scores"],
};

const openaiParse = vi.fn();
const geminiGenerate = vi.fn();
const geminiList = vi.fn();
let openaiConfigured = true;
let geminiConfigured = true;

vi.mock("@/lib/server/openai", async (orig) => ({
  ...(await orig<typeof import("@/lib/server/openai")>()),
  getOpenAI: () => (openaiConfigured ? { responses: { parse: openaiParse } } : null),
}));
vi.mock("@/lib/server/gemini", async (orig) => ({
  ...(await orig<typeof import("@/lib/server/gemini")>()),
  getGemini: () => (geminiConfigured ? { models: { generateContent: geminiGenerate, list: geminiList } } : null),
}));

const { analyzeTranscript } = await import("@/lib/server/analysis-llm");

beforeEach(() => {
  vi.clearAllMocks();
  openaiConfigured = geminiConfigured = true;
  vi.stubEnv("GEMINI_ANALYSIS_MODEL", "gemini-test-flash");
});

describe("analyzeTranscript", () => {
  it("uses the preferred provider and validates the output", async () => {
    geminiGenerate.mockResolvedValue({ text: JSON.stringify(valid), usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } });
    const r = await analyzeTranscript("prompt", "gemini");
    expect(r).toMatchObject({ provider: "gemini", model: "gemini-test-flash", usage: { inputTokens: 10, outputTokens: 5 } });
    expect(geminiGenerate.mock.calls[0][0].config.responseJsonSchema).toBeTruthy();
    expect(openaiParse).not.toHaveBeenCalled();
  });

  it("falls back to Gemini when OpenAI has no credits", async () => {
    openaiParse.mockRejectedValue(OpenAI.APIError.generate(429, { error: { code: "insufficient_quota", message: "quota" } }, undefined, new Headers()));
    geminiGenerate.mockResolvedValue({ text: JSON.stringify(valid) });
    const r = await analyzeTranscript("prompt", "openai");
    expect(r.provider).toBe("gemini");
  });

  it("repairs one invalid Gemini answer, then fails clearly", async () => {
    geminiGenerate.mockResolvedValueOnce({ text: "{not json" }).mockResolvedValueOnce({ text: JSON.stringify(valid) });
    expect((await analyzeTranscript("p", "gemini")).provider).toBe("gemini");
    geminiGenerate.mockResolvedValue({ text: JSON.stringify({ ...valid, scores: {} }) });
    openaiConfigured = false;
    await expect(analyzeTranscript("p", "gemini")).rejects.toMatchObject({ code: "analysis_invalid" });
  });

  it("does not fall back on non-account errors", async () => {
    openaiParse.mockRejectedValue(OpenAI.APIError.generate(401, { error: { message: "bad key" } }, undefined, new Headers()));
    await expect(analyzeTranscript("p", "openai")).rejects.toMatchObject({ code: "openai_auth" });
    expect(geminiGenerate).not.toHaveBeenCalled();
  });

  it("reports when nothing is configured", async () => {
    openaiConfigured = geminiConfigured = false;
    await expect(analyzeTranscript("p", "openai")).rejects.toMatchObject({ code: "no_provider" });
  });
});

import { ApiError } from "@google/genai";
describe("Gemini text model fallback", () => {
  it("ranks stable flash models first and skips non-text models", async () => {
    const { rankTextModels } = await import("@/lib/server/analysis-llm");
    expect(
      rankTextModels(["models/gemini-3-flash-preview", "models/gemini-2.5-flash", "models/gemini-2.5-flash-lite", "models/gemini-2.5-pro", "models/gemini-2.5-flash-preview-tts", "models/gemma-3-27b-it"]),
    ).toEqual(["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.5-pro", "gemini-3-flash-preview"]);
  });

  it("moves to the next model when one has no free quota, then remembers the working one", async () => {
    vi.stubEnv("GEMINI_ANALYSIS_MODEL", "");
    const list = async function* () {
      yield { name: "models/gemini-9-flash", supportedActions: ["generateContent"] };
      yield { name: "models/gemini-9-flash-lite", supportedActions: ["generateContent"] };
    };
    geminiList.mockImplementation(async () => list());
    geminiGenerate.mockImplementation(async ({ model }: { model: string }) => {
      if (model === "gemini-9-flash") throw new ApiError({ status: 429, message: "RESOURCE_EXHAUSTED quota metric generate_content_free_tier_requests, limit: 0" });
      return { text: JSON.stringify(valid) };
    });
    const r = await analyzeTranscript("p", "gemini");
    expect(r.model).toBe("gemini-9-flash-lite");
    geminiGenerate.mockClear();
    await analyzeTranscript("p", "gemini");
    expect(geminiGenerate.mock.calls[0][0].model).toBe("gemini-9-flash-lite");
  });

  it("explains a daily free-tier limit clearly when every model is exhausted", async () => {
    vi.stubEnv("GEMINI_ANALYSIS_MODEL", "gemini-pinned");
    openaiConfigured = false;
    geminiGenerate.mockRejectedValue(new ApiError({ status: 429, message: "Quota exceeded for metric GenerateRequestsPerDayPerProjectPerModel-FreeTier" }));
    await expect(analyzeTranscript("p", "gemini")).rejects.toMatchObject({ code: "gemini_rate_limited", message: expect.stringContaining("daily free limit") });
  });
});
