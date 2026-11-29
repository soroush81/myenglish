import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

const EXERCISE = JSON.parse(readFileSync("tests/e2e/fixtures/listening-exercise.json", "utf8"));

test("listening lab: level, labeled synthetic audio, hidden transcript, questions, diagnosis, save", async ({ page }) => {
  await page.route("**/api/practice/**", (route) => route.fulfill({ json: { id: "66666666-6666-4666-8666-666666666666", recordedSeconds: 0 } }));
  let generated: { level: number } | null = null;
  await page.route("**/api/listening/generate", async (route) => {
    generated = route.request().postDataJSON();
    await route.fulfill({ json: EXERCISE });
  });
  let completed: Record<string, unknown> | null = null;
  await page.route("**/api/listening/*/complete", async (route) => {
    completed = route.request().postDataJSON();
    await route.fulfill({ json: { score: 75, correct: 3, total: 4, mainDifficulty: "connected_speech", misses: [] } });
  });
  let savedVocab: Record<string, unknown> | null = null;
  await page.route("**/api/vocabulary", async (route) => {
    savedVocab = route.request().postDataJSON();
    await route.fulfill({ json: { id: "x" } });
  });

  await signIn(page, "/listening");
  await page.getByRole("radio", { name: /Level 3/ }).click();
  await page.getByRole("button", { name: "Start exercise" }).click();
  expect(generated!.level).toBe(3);

  await expect(page.getByText("Weekend plans gone sideways")).toBeVisible();
  await expect(page.getByText("AI-written · synthetic voices")).toBeVisible();
  // Transcript is hidden until asked for.
  await expect(page.getByText("Honestly? I kinda bailed.", { exact: false })).toBeHidden();
  await page.getByRole("button", { name: "Show transcript" }).click();
  await expect(page.getByText("Honestly? I kinda bailed. It's supposed to pour all Saturday.")).toBeVisible();

  const answer = async (q: number, option: string) => page.getByRole("radiogroup", { name: `Question ${q}` }).getByRole("radio", { name: option }).click();
  await answer(1, "Rain is expected");
  await answer(2, "Confused"); // wrong
  await answer(3, "Backed out");
  await answer(4, "A movie night");
  await page.getByRole("button", { name: "Check answers" }).click();
  await expect(page.getByText("The answer was in:")).toBeVisible();
  await page.getByRole("radiogroup", { name: "Why was question 2 hard?" }).getByRole("radio", { name: "Words ran together" }).click();
  await page.getByRole("button", { name: "Save result" }).click();

  await expect(page.getByText("3/4 correct (75%)")).toBeVisible();
  await expect(page.getByText("Try Shadowing → Linking and Reductions", { exact: false })).toBeVisible();
  expect(completed).toMatchObject({ answers: [1, 3, 0, 1], reasons: [null, "connected_speech", null, null], usedTranscript: true, playbackRate: 1 });

  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: "Saved" })).toBeVisible();
  expect(savedVocab).toMatchObject({ expression: "bail", source: "manual" });
});
