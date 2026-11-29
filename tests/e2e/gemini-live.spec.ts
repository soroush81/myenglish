import { expect, test, type WebSocketRoute } from "@playwright/test";
import { readFileSync } from "node:fs";
import { chooseVoiceProvider, signIn } from "./helpers";

const REPORT = JSON.parse(readFileSync("tests/e2e/fixtures/analysis-report.json", "utf8"));

/**
 * Exercises the real GeminiLiveEngine (Google's official @google/genai web SDK) in the browser.
 * Only Google is replaced: Playwright intercepts the Live API WebSocket and speaks the Live protocol
 * (setupComplete, serverContent with audio + transcriptions, interrupted, turnComplete, session
 * resumption, goAway). The app's token endpoint is intercepted to hand out a fake ephemeral token.
 */

// 0.2 s of a 440 Hz tone as 24 kHz 16-bit PCM, base64: real playable audio for the scheduler.
const TONE = (() => {
  const n = 4800;
  const buf = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / 24000) * 8000), i * 2);
  return buf.toString("base64");
})();

test("Gemini engine: token, setup, mic upload, audio + transcripts, barge-in, mute, resume, end", async ({ page }) => {
  await signIn(page, "/settings");
  await chooseVoiceProvider(page, "gemini");

  const tokenRequests: Record<string, unknown>[] = [];
  await page.route("**/api/voice/gemini-token", async (route) => {
    tokenRequests.push(route.request().postDataJSON());
    await route.fulfill({
      json: {
        token: `auth_tokens/fake-${tokenRequests.length}`,
        model: "gemini-test-native-audio",
        learningSessionId: "44444444-4444-4444-8444-444444444444",
        topic: { id: "tipping-debate", category: "Debate" },
        maxSessionSeconds: 1200,
      },
    });
  });
  const persisted: { url: string; body: Record<string, unknown> }[] = [];
  await page.route("**/api/sessions/*/*", async (route) => {
    const url = route.request().url();
    if (url.endsWith("/analyze")) return route.fulfill({ json: REPORT });
    persisted.push({ url, body: route.request().postDataJSON() });
    await route.fulfill({ json: { saved: 1, recordedSeconds: 3, status: "completed" } });
  });

  const sockets: { ws: WebSocketRoute; url: string; received: Record<string, unknown>[] }[] = [];
  await page.routeWebSocket(/generativelanguage\.googleapis\.com/, (ws) => {
    const entry = { ws, url: ws.url(), received: [] as Record<string, unknown>[] };
    sockets.push(entry);
    ws.onMessage((raw) => {
      const msg = JSON.parse(typeof raw === "string" ? raw : raw.toString());
      entry.received.push(msg);
      if (msg.setup) ws.send(JSON.stringify({ setupComplete: {} }));
    });
  });
  const send = (i: number, msg: unknown) => sockets[i].ws.send(JSON.stringify(msg));

  await page.goto("/speaking");
  await expect(page.getByText("Live · Gemini")).toBeVisible();
  await page.getByRole("button", { name: "Start conversation" }).click();
  await expect(page.getByRole("button", { name: "Mute microphone" })).toBeVisible({ timeout: 15_000 });

  // Connected with the ephemeral token to the constrained endpoint; the setup names the locked model.
  expect(sockets[0].url).toMatch(/BidiGenerateContentConstrained/);
  expect(sockets[0].url).toContain("fake-1");
  expect(JSON.stringify(sockets[0].received[0])).toContain("gemini-test-native-audio");

  // Mic audio streams up as 16 kHz PCM.
  await expect.poll(() => sockets[0].received.filter((m) => JSON.stringify(m).includes("audio/pcm;rate=16000")).length, { timeout: 10_000 }).toBeGreaterThan(2);

  // Alex speaks: audio + streamed transcription, then the turn completes.
  send(0, { serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: "audio/pcm;rate=24000", data: TONE } }] }, outputTranscription: { text: "Hey! Should tipping " } } });
  send(0, { serverContent: { outputTranscription: { text: "be abolished?" } } });
  send(0, { serverContent: { turnComplete: true } });
  const transcript = page.getByRole("list", { name: "Conversation transcript" });
  await expect(transcript.getByText("Hey! Should tipping be abolished?")).toBeVisible();

  // The learner answers; then interrupts a new Alex turn (barge-in).
  send(0, { serverContent: { inputTranscription: { text: "I think it should stay." } } });
  send(0, { serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: "audio/pcm;rate=24000", data: TONE } }] }, outputTranscription: { text: "Interesting, but" } } });
  send(0, { serverContent: { interrupted: true } });
  await expect(transcript.getByText("I think it should stay.")).toBeVisible();
  await expect(transcript.getByText("Interesting, but")).toBeVisible();

  // Mute tells Gemini the audio stream paused and stops uploading.
  await page.getByRole("button", { name: "Mute microphone" }).click();
  await expect.poll(() => sockets[0].received.some((m) => JSON.stringify(m).includes("audioStreamEnd"))).toBe(true);
  await page.getByRole("button", { name: "Unmute microphone" }).click();

  // Resumption handle, then the server announces it will close (connection time limit) → seamless reconnect.
  send(0, { sessionResumptionUpdate: { newHandle: "resume-handle-1", resumable: true } });
  send(0, { goAway: { timeLeft: "5s" } });
  await expect.poll(() => sockets.length, { timeout: 15_000 }).toBe(2);
  expect(tokenRequests[1]).toMatchObject({ learningSessionId: "44444444-4444-4444-8444-444444444444", resumeHandle: "resume-handle-1" });
  await expect(page.getByText("Reconnected. Alex remembers the conversation so far.")).toBeVisible();

  send(1, { serverContent: { outputTranscription: { text: "Where were we?" } } });
  send(1, { serverContent: { turnComplete: true } });
  await expect(transcript.getByText("Where were we?")).toBeVisible();

  // End: transcript saved in order, session closed.
  await page.getByRole("button", { name: "End", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Nice conversation" })).toBeVisible();
  const saved = persisted.filter((p) => p.url.endsWith("/turns")).flatMap((p) => p.body.turns as { speaker: string; text: string; index: number }[]);
  expect(saved.sort((a, b) => a.index - b.index).map((t) => [t.speaker, t.text])).toEqual([
    ["coach", "Hey! Should tipping be abolished?"],
    ["user", "I think it should stay."],
    ["coach", "Interesting, but"],
    ["coach", "Where were we?"],
  ]);
  expect(persisted.find((p) => p.url.endsWith("/end"))?.body).toMatchObject({ reason: "user_ended" });

  // The post-session analysis appears automatically.
  await expect(page.getByRole("heading", { name: "Alex's feedback" })).toBeVisible();
  await expect(page.getByText("Strong opinions, now stretch your answers a bit longer.")).toBeVisible();
  await expect(page.getByText("I am agree with you")).toBeVisible();
  await expect(page.getByText("“Yeah, I'm with you on that”")).toBeVisible();
  await expect(page.getByText("agree فعل است و با am نمی‌آید.")).toBeVisible();
  await expect(page.getByText("Expressions to start using")).toBeVisible();
  await expect(page.getByText("AI estimate · this conversation")).toBeVisible();
  await expect(page.getByText("Measured", { exact: true })).toBeVisible();
});
