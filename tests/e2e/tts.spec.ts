import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

const EXERCISE = JSON.parse(readFileSync("tests/e2e/fixtures/listening-exercise.json", "utf8"));

/** 0.3 s of a 440 Hz tone as a real WAV file. */
function wav() {
  const n = 7200;
  const pcm = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) pcm.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / 24000) * 6000), i * 2);
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + pcm.length, 4); h.write("WAVE", 8); h.write("fmt ", 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(24000, 24);
  h.writeUInt32LE(48000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write("data", 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

test.beforeEach(async ({ page }) => {
  await page.route("**/api/practice/**", (route) => route.fulfill({ json: { id: "66666666-6666-4666-8666-666666666666", recordedSeconds: 0 } }));
});

test("listening plays natural two-voice AI audio when available", async ({ page }) => {
  let ttsCalls = 0;
  await page.route("**/api/listening/generate", (route) => route.fulfill({ json: EXERCISE }));
  await page.route("**/api/tts/listening/*", async (route) => {
    ttsCalls++;
    await route.fulfill({ body: wav(), headers: { "Content-Type": "audio/wav" } });
  });
  await signIn(page, "/listening");
  await page.getByRole("button", { name: "Start exercise" }).click();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByText("AI-written · AI voices (Gemini)")).toBeVisible();
  await expect(page.getByRole("button", { name: /Play again/ })).toBeVisible({ timeout: 10_000 });
  await page.getByRole("button", { name: /Play again/ }).click();
  expect(ttsCalls).toBe(1); // audio is reused for replays
});

test("listening falls back to browser voices with a clear note when AI voices are unavailable", async ({ page }) => {
  await page.route("**/api/listening/generate", (route) => route.fulfill({ json: EXERCISE }));
  await page.route("**/api/tts/listening/*", (route) =>
    route.fulfill({ status: 503, json: { error: { code: "gemini_tts_unavailable", message: "The AI voice isn't available on your free tier right now (quota). Using your browser's voice instead." } } }),
  );
  await signIn(page, "/listening");
  await page.getByRole("button", { name: "Start exercise" }).click();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByText("isn't available on your free tier right now", { exact: false })).toBeVisible();
  await expect(page.getByText("AI-written · synthetic voices")).toBeVisible();
});

test("shadowing reference uses the AI voice and caches it per sentence", async ({ page }) => {
  const requested: string[] = [];
  await page.route("**/api/tts/shadowing", async (route) => {
    requested.push(route.request().postDataJSON().sentenceId);
    await route.fulfill({ body: wav(), headers: { "Content-Type": "audio/wav" } });
  });
  await signIn(page, "/shadowing");
  await page.getByRole("button", { name: "Listen" }).click();
  await expect(page.getByText("AI-generated natural American voice (Gemini)", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Slow" }).click();
  expect(requested).toEqual(["flap_t-1"]);
});
