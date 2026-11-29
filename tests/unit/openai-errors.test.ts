import OpenAI from "openai";
import { describe, expect, it } from "vitest";
import { describeOpenAIError } from "@/lib/server/openai";

const apiError = (status: number, body: Record<string, unknown>) =>
  OpenAI.APIError.generate(status, { error: body }, undefined, new Headers());

describe("describeOpenAIError", () => {
  it("separates missing credits from rate limiting", () => {
    expect(describeOpenAIError(apiError(429, { code: "insufficient_quota", message: "You exceeded your current quota" })).code).toBe("openai_no_credits");
    expect(describeOpenAIError(apiError(429, { code: "rate_limit_exceeded", message: "Rate limit reached" })).code).toBe("openai_rate_limited");
  });
  it("maps auth and model errors", () => {
    expect(describeOpenAIError(apiError(401, { message: "bad key" })).code).toBe("openai_auth");
    expect(describeOpenAIError(apiError(404, { message: "model not found" })).code).toBe("openai_model");
  });
});
