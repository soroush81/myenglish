import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("shadowing: pick a feature, record with the mic, check, see word-level feedback", async ({ page }) => {
  await page.route("**/api/practice/**", (route) => route.fulfill({ json: { id: "66666666-6666-4666-8666-666666666666", recordedSeconds: 0 } }));
  let uploaded: { sentenceId: string; size: number } | null = null;
  await page.route("**/api/shadowing/attempt", async (route) => {
    const body = route.request().postDataBuffer();
    const text = body?.toString("latin1") ?? "";
    uploaded = { sentenceId: /name="sentenceId"\r\n\r\n([^\r]+)/.exec(text)?.[1] ?? "", size: body?.length ?? 0 };
    await route.fulfill({
      json: {
        transcript: "I sink those tree things are worth the money",
        matchRatio: 0.778,
        words: [
          { word: "i", status: "ok" }, { word: "think", status: "changed", heard: "sink" }, { word: "those", status: "ok" },
          { word: "three", status: "changed", heard: "tree" }, { word: "things", status: "ok" },
        ],
        feedback: ["Several words weren't recognized.", "Focus words to rework: think, three."],
        missedFocus: ["think", "three"],
        saved: true,
      },
    });
  });

  await signIn(page, "/shadowing");
  await page.getByRole("tab", { name: "TH", exact: true }).click();
  await expect(page.getByText("I think those three things are worth the money.", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Record yourself" }).click();
  await expect(page.getByText("Recording…")).toBeVisible();
  await page.waitForTimeout(1200);
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByLabel("Your recording")).toBeVisible();
  await page.getByRole("button", { name: "Check" }).click();

  await expect(page.getByText("78%")).toBeVisible();
  await expect(page.getByText("think → sink")).toBeVisible();
  await expect(page.getByText("Focus words to rework: think, three.")).toBeVisible();
  await expect(page.getByText("not an exact phoneme analysis", { exact: false })).toBeVisible();
  expect(uploaded!.sentenceId).toBe("th-1");
  expect(uploaded!.size).toBeGreaterThan(500); // a real recording from the (fake) microphone was uploaded
});
