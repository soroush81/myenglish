import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test.describe("vocabulary (populated account)", () => {
  test.skip(!process.env.MOCK_FIXTURE, "needs the populated fixture");

  test("library search and filters", async ({ page }) => {
    await signIn(page, "/vocabulary");
    await expect(page.getByRole("heading", { name: "Expression library" })).toBeVisible();
    await page.getByLabel("Search").fill("ground");
    await expect(page.getByText("hit the ground running", { exact: true })).toBeVisible();
    await expect(page.getByText("I'm with you on that", { exact: true })).toBeHidden();
  });

  test("active-recall review: mistakes first, reveal, grade, finish", async ({ page }) => {
    const graded: { url: string; grade: number }[] = [];
    await page.route("**/api/reviews/*", async (route) => {
      graded.push({ url: route.request().url(), grade: route.request().postDataJSON().grade });
      await route.fulfill({ json: { dueAt: "2026-11-30T10:00:00Z", intervalDays: 1, mastery: "learning" } });
    });
    await page.route("**/api/practice/**", (route) => route.fulfill({ json: { id: "66666666-6666-4666-8666-666666666666", recordedSeconds: 0 } }));
    await signIn(page, "/vocabulary?mode=review");
    // The repeated, lapsed mistake has the highest priority.
    await expect(page.getByText("Say it correctly:")).toBeVisible();
    await expect(page.getByText("“I am agree with you.”")).toBeVisible();
    await page.getByLabel("Your answer").fill("I agree with you");
    await page.getByRole("button", { name: "Reveal" }).click();
    await expect(page.getByText("Your typed answer matches.")).toBeVisible();
    await page.getByRole("button", { name: /Good/ }).click();
    await expect(page.getByText("What's the expression that means…")).toBeVisible();
    await page.getByRole("button", { name: "Reveal" }).click();
    await page.getByRole("button", { name: /Again/ }).click();
    await expect(page.getByText("Review done")).toBeVisible();
    expect(graded.map((g) => g.grade)).toEqual([4, 1]);
    expect(graded[0].url).toContain("/api/reviews/r1");
  });

  test("expressions: suggest, save, and check active use", async ({ page }) => {
    await page.route("**/api/practice/**", (route) => route.fulfill({ json: { id: "66666666-6666-4666-8666-666666666666", recordedSeconds: 0 } }));
    await page.route("**/api/vocabulary/suggest", (route) =>
      route.fulfill({ json: { expressions: [{ expression: "play it by ear", kind: "idiom", meaning: "decide as you go", meaning_fa: null, example: "Let's play it by ear tonight.", register: "informal", difficulty: "B2" }] } }),
    );
    await page.route("**/api/vocabulary/check", (route) =>
      route.fulfill({ json: { uses_expression: true, correct: true, natural: false, feedback: "Right meaning; slightly stiff.", improved: "Let's just play it by ear.", counted: true } }),
    );
    await signIn(page, "/vocabulary?mode=expressions");
    await page.getByRole("button", { name: "Get 5 new expressions" }).click();
    await expect(page.getByText("play it by ear", { exact: true }).first()).toBeVisible();
    await page.getByRole("button", { name: "Save to library" }).click();
    await expect(page.getByRole("button", { name: "Saved" })).toBeVisible();

    await page.getByLabel(/Your sentence using/).first().fill("I'm with you on that idea.");
    await page.getByRole("button", { name: "Check my sentence" }).first().click();
    await expect(page.getByText("Correct, but could sound more natural")).toBeVisible();
    await expect(page.getByText("Try: “Let's just play it by ear.”")).toBeVisible();
  });
});
