import "server-only";

import type { GoogleGenAI } from "@google/genai";
import { pcmRateFromMime } from "@/lib/voice/pcm";
import { pcmToWav } from "@/lib/voice/wav";
import { AnalysisError } from "./analysis-llm";
import { describeGeminiError } from "./gemini";

/** Rank TTS models from the key's own list: stable before preview, full before lite, newest first. */
export function rankTtsModels(names: string[]): string[] {
  const tts = [...new Set(names.map((n) => n.replace(/^models\//, "")).filter((n) => /tts/i.test(n) && /^gemini/i.test(n)))];
  const score = (n: string) => (/preview|exp/.test(n) ? 0 : 2) + (/lite/.test(n) ? 0 : 1);
  return tts.sort((a, b) => score(b) - score(a) || b.localeCompare(a, undefined, { numeric: true }));
}

let cached: { at: number; names: string[] } | null = null;
let lastWorking: string | null = null;
const exhaustedUntil = new Map<string, number>();

async function candidates(ai: GoogleGenAI) {
  const pinned = process.env.GEMINI_TTS_MODEL;
  if (pinned) return [pinned.replace(/^models\//, "")];
  if (!cached || Date.now() - cached.at > 3600_000) {
    const names: string[] = [];
    const pager = await ai.models.list({ config: { pageSize: 100 } });
    for await (const m of pager) if (m.name && m.supportedActions?.includes("generateContent")) names.push(m.name);
    cached = { at: Date.now(), names: rankTtsModels(names) };
  }
  return cached.names;
}

/** Two configurable prebuilt voices (GEMINI_TTS_VOICES="Kore,Puck"). */
export function ttsVoices(): [string, string] {
  const [a, b] = (process.env.GEMINI_TTS_VOICES ?? "Kore,Puck").split(",").map((s) => s.trim()).filter(Boolean);
  return [a ?? "Kore", b ?? a ?? "Puck"];
}

export type TtsRequest =
  | { kind: "single"; text: string; style: string }
  | { kind: "dialogue"; speakers: [string, string]; lines: { speaker: string; text: string }[]; style: string };

/**
 * Synthesize speech with a Gemini TTS model (natural voices; dialogue uses Gemini's two-speaker mode).
 * Tries the next TTS model on quota (429) or unavailability (404). Returns a playable WAV.
 */
export async function synthesize(ai: GoogleGenAI, req: TtsRequest): Promise<{ wav: Uint8Array; model: string }> {
  const names = await candidates(ai);
  if (!names.length) throw new AnalysisError("gemini_tts_unavailable", "No Gemini text-to-speech model is available to this key.", 502);
  const [v1, v2] = ttsVoices();
  const now = Date.now();
  const ordered = [...(lastWorking && names.includes(lastWorking) ? [lastWorking] : []), ...names.filter((n) => n !== lastWorking && (exhaustedUntil.get(n) ?? 0) < now)].slice(0, 3);

  const prompt =
    req.kind === "single"
      ? `${req.style}\n${req.text}`
      : `${req.style}\n${req.lines.map((l) => `${l.speaker}: ${l.text}`).join("\n")}`;
  const speechConfig =
    req.kind === "single"
      ? { voiceConfig: { prebuiltVoiceConfig: { voiceName: v1 } } }
      : {
          multiSpeakerVoiceConfig: {
            speakerVoiceConfigs: [
              { speaker: req.speakers[0], voiceConfig: { prebuiltVoiceConfig: { voiceName: v1 } } },
              { speaker: req.speakers[1], voiceConfig: { prebuiltVoiceConfig: { voiceName: v2 } } },
            ],
          },
        };

  let lastErr: unknown = null;
  for (const model of ordered.length ? ordered : names.slice(0, 1)) {
    try {
      const res = await ai.models.generateContent({
        model,
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        config: { responseModalities: ["AUDIO"], speechConfig },
      });
      const part = res.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
      if (!part?.inlineData?.data) throw new AnalysisError("gemini_tts_empty", "The voice model returned no audio.", 502);
      const pcm = Buffer.from(part.inlineData.data, "base64");
      lastWorking = model;
      return { wav: pcmToWav(new Uint8Array(pcm), pcmRateFromMime(part.inlineData.mimeType)), model };
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (status !== 429 && status !== 404) {
        if (err instanceof AnalysisError) throw err;
        const e = describeGeminiError(err);
        throw new AnalysisError(e.code === "gemini_auth" ? e.code : "gemini_tts_failed", e.code === "gemini_auth" ? e.message : "The AI voice couldn't be generated.", e.status);
      }
      lastErr = err;
      if (lastWorking === model) lastWorking = null;
      const msg = String((err as Error).message ?? "");
      exhaustedUntil.set(model, now + (status === 404 || /limit:\s*0\b|per ?day|PerDay/i.test(msg) ? 6 * 3600_000 : 60_000));
    }
  }
  const status = (lastErr as { status?: number })?.status;
  throw new AnalysisError(
    "gemini_tts_unavailable",
    status === 429 ? "The AI voice isn't available on your free tier right now (quota). Using your browser's voice instead." : "No AI voice model is available to this key.",
    503,
  );
}
