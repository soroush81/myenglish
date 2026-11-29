import { ApiError } from "@google/genai";
import { describe, expect, it, vi } from "vitest";
import { pcmToWav } from "@/lib/voice/wav";

describe("pcmToWav", () => {
  it("writes a valid 16-bit mono WAV header", () => {
    const wav = pcmToWav(new Uint8Array([1, 0, 2, 0]), 24000);
    const v = new DataView(wav.buffer);
    const tag = (o: number) => String.fromCharCode(...wav.slice(o, o + 4));
    expect([tag(0), tag(8), tag(12), tag(36)]).toEqual(["RIFF", "WAVE", "fmt ", "data"]);
    expect(v.getUint32(24, true)).toBe(24000);
    expect(v.getUint16(34, true)).toBe(16);
    expect(v.getUint32(40, true)).toBe(4);
    expect(wav.length).toBe(48);
  });
});

describe("Gemini TTS", () => {
  it("ranks stable full TTS models first and ignores non-TTS models", async () => {
    const { rankTtsModels } = await import("@/lib/server/gemini-tts");
    expect(rankTtsModels(["models/gemini-3.1-flash-tts-preview", "models/gemini-3.8-flash-lite-tts", "models/gemini-3.8-flash-tts", "models/gemini-2.5-flash"])).toEqual([
      "gemini-3.8-flash-tts",
      "gemini-3.8-flash-lite-tts",
      "gemini-3.1-flash-tts-preview",
    ]);
  });

  it("falls back to the next TTS model on quota and returns playable WAV with two voices", async () => {
    vi.stubEnv("GEMINI_TTS_MODEL", "");
    const { synthesize } = await import("@/lib/server/gemini-tts");
    const calls: { model: string; config: Record<string, unknown> }[] = [];
    const ai = {
      models: {
        list: async () =>
          (async function* () {
            yield { name: "models/gemini-9-flash-tts", supportedActions: ["generateContent"] };
            yield { name: "models/gemini-9-flash-lite-tts", supportedActions: ["generateContent"] };
          })(),
        generateContent: async (req: { model: string; config: Record<string, unknown> }) => {
          calls.push(req);
          if (req.model === "gemini-9-flash-tts") throw new ApiError({ status: 429, message: "limit: 0" });
          return { candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/L16;codec=pcm;rate=24000", data: Buffer.from([0, 0, 1, 0]).toString("base64") } }] } }] };
        },
      },
    };
    const r = await synthesize(ai as never, { kind: "dialogue", speakers: ["Maya", "Jordan"], lines: [{ speaker: "Maya", text: "Hi" }], style: "Read:" });
    expect(r.model).toBe("gemini-9-flash-lite-tts");
    expect(String.fromCharCode(...r.wav.slice(0, 4))).toBe("RIFF");
    const sc = calls[1].config.speechConfig as { multiSpeakerVoiceConfig: { speakerVoiceConfigs: { speaker: string }[] } };
    expect(sc.multiSpeakerVoiceConfig.speakerVoiceConfigs.map((s) => s.speaker)).toEqual(["Maya", "Jordan"]);
    expect(calls[1].config.responseModalities).toEqual(["AUDIO"]);
  });
});
