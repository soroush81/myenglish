import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("voice API rejects unauthenticated requests", async ({ request }) => {
  const res = await request.post("/api/voice/session", { data: { sdp: "v=0\r\n..." }, maxRedirects: 0 });
  expect(res.status()).toBe(401);
});

test("live mode explains missing OpenAI credentials and offers the labeled demo", async ({ page }) => {
  await signIn(page, "/speaking");
  await expect(page.getByRole("heading", { name: "Live voice isn't set up yet" })).toBeVisible();
  // The server endpoint refuses clearly too (never a fake session).
  const res = await page.request.post("/api/voice/session", { data: { sdp: "v=0\r\no=- 1 1 IN IP4 0.0.0.0\r\n" } });
  expect(res.status()).toBe(503);
  expect((await res.json()).error.code).toBe("openai_not_configured");
  await page.getByRole("link", { name: "Try the simulated demo" }).first().click();
  await expect(page).toHaveURL(/demo=1/);
  await expect(page.getByText("Simulated demo (not AI)")).toBeVisible();
});

test("simulated demo runs a full conversation loop with mic, transcript, mute and end", async ({ page }) => {
  await signIn(page, "/speaking?demo=1");
  await page.getByRole("button", { name: "Start conversation" }).click();
  const transcript = page.getByRole("list", { name: "Conversation transcript" });
  await expect(transcript.getByText(/This is a simulated demo/)).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole("button", { name: "Mute microphone" })).toBeVisible();

  await page.getByLabel("Type a reply").fill("I went hiking with some friends.");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(transcript.getByText("I went hiking with some friends.")).toBeVisible();
  await expect(transcript.getByText(/Tell me more about that/)).toBeVisible({ timeout: 10_000 });

  await page.getByRole("button", { name: "Mute microphone" }).click();
  await expect(page.getByRole("status").filter({ hasText: "You're muted" })).toBeVisible();
  await page.getByRole("button", { name: "Unmute microphone" }).click();

  await page.getByRole("button", { name: "End", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Nice conversation" })).toBeVisible();
  await expect(page.getByText("Simulated demo: nothing was saved.")).toBeVisible();
  await expect(page.getByText("Your turns").locator("..")).toContainText("1");
});

test("transcript panel can be collapsed", async ({ page }) => {
  await signIn(page, "/speaking?demo=1");
  await expect(page.getByText("The live transcript appears here.")).toBeVisible();
  await page.getByRole("button", { name: /Transcript/ }).click();
  await expect(page.getByText("The live transcript appears here.")).toBeHidden();
});
