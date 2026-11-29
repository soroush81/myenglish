import "server-only";

import OpenAI from "openai";
import { getServerConfig } from "@/lib/server-env";

let client: OpenAI | null = null;

/** Server-only OpenAI client. Returns null when OPENAI_API_KEY is missing (never throws at import time). */
export function getOpenAI(): OpenAI | null {
  const { openaiApiKey } = getServerConfig();
  if (!openaiApiKey) return null;
  client ??= new OpenAI({ apiKey: openaiApiKey, maxRetries: 1, timeout: 30_000 });
  return client;
}

/** Map an OpenAI SDK error to a safe, user-facing message without leaking request details. */
export function describeOpenAIError(err: unknown): { status: number; code: string; message: string } {
  if (err instanceof OpenAI.APIConnectionTimeoutError || err instanceof OpenAI.APIConnectionError) {
    return { status: 504, code: "openai_unreachable", message: "Couldn't reach OpenAI. Check your connection and try again." };
  }
  if (err instanceof OpenAI.APIError) {
    const status = err.status ?? 502;
    if (status === 401) return { status: 502, code: "openai_auth", message: "The OpenAI API key was rejected. Check OPENAI_API_KEY." };
    if (status === 403) return { status: 502, code: "openai_forbidden", message: "This OpenAI account doesn't have access to the requested model." };
    if (status === 404) return { status: 502, code: "openai_model", message: "The configured model isn't available to this API key." };
    if (status === 429 && (err.code === "insufficient_quota" || /quota|billing/i.test(err.message))) {
      return {
        status: 402,
        code: "openai_no_credits",
        message: "Your OpenAI account has no API credits. Add credits at platform.openai.com → Settings → Billing (ChatGPT Plus doesn't include API usage).",
      };
    }
    if (status === 429) return { status: 503, code: "openai_rate_limited", message: "OpenAI is rate-limiting requests. Wait a minute and try again." };
    if (status === 400) return { status: 502, code: "openai_bad_request", message: "OpenAI rejected the session setup." };
    return { status: 502, code: "openai_unavailable", message: "OpenAI is temporarily unavailable. Try again shortly." };
  }
  return { status: 500, code: "internal", message: "Something went wrong starting the session." };
}
