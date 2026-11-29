import { ApiError } from "@google/genai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { describeGeminiError, rankLiveModels } from "@/lib/server/gemini";
import { resolveVoiceProvider } from "@/lib/server-env";

describe("rankLiveModels", () => {
  it("keeps only Live-capable models and prefers native audio", () => {
    const ranked = rankLiveModels([
      { name: "models/gemini-text-only", supportedActions: ["generateContent"] },
      { name: "models/gemini-2.0-flash-live-001", supportedActions: ["bidiGenerateContent"] },
      { name: "models/gemini-2.5-flash-native-audio-latest", supportedActions: ["generateContent", "bidiGenerateContent"] },
      { name: "models/gemini-exp-live", supportedActions: ["bidiGenerateContent"] },
      { supportedActions: ["bidiGenerateContent"] },
    ]);
    expect(ranked.map((m) => m.name)).toEqual(["gemini-2.5-flash-native-audio-latest", "gemini-2.0-flash-live-001", "gemini-exp-live"]);
  });

  it("returns nothing when no model supports the Live API", () => {
    expect(rankLiveModels([{ name: "models/x", supportedActions: ["generateContent"] }])).toEqual([]);
  });
});

describe("describeGeminiError", () => {
  // Shape verified against the real endpoint: 400 INVALID_ARGUMENT "API key not valid".
  it("recognizes an invalid key", () => {
    const e = new ApiError({ status: 400, message: '{"error":{"code":400,"message":"API key not valid. Please pass a valid API key."}}' });
    expect(describeGeminiError(e).code).toBe("gemini_auth");
  });
  it("maps quota, permission and model errors", () => {
    expect(describeGeminiError(new ApiError({ status: 429, message: "RESOURCE_EXHAUSTED" })).code).toBe("gemini_rate_limited");
    expect(describeGeminiError(new ApiError({ status: 403, message: "denied" })).code).toBe("gemini_forbidden");
    expect(describeGeminiError(new ApiError({ status: 404, message: "no model" })).code).toBe("gemini_model");
  });
});

describe("resolveVoiceProvider", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("returns null without keys, and the only configured provider otherwise", () => {
    vi.stubEnv("OPENAI_API_KEY", "");
    vi.stubEnv("GEMINI_API_KEY", "");
    expect(resolveVoiceProvider()).toBeNull();
    vi.stubEnv("GEMINI_API_KEY", "g");
    expect(resolveVoiceProvider("openai")).toBe("gemini"); // preference ignored when not configured
  });

  it("honors the learner's preference, then VOICE_PROVIDER, then OpenAI first", () => {
    vi.stubEnv("OPENAI_API_KEY", "o");
    vi.stubEnv("GEMINI_API_KEY", "g");
    vi.stubEnv("VOICE_PROVIDER", "");
    expect(resolveVoiceProvider()).toBe("openai");
    vi.stubEnv("VOICE_PROVIDER", "gemini");
    expect(resolveVoiceProvider()).toBe("gemini");
    expect(resolveVoiceProvider("openai")).toBe("openai");
  });
});
