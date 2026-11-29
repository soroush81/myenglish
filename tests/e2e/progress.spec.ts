import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("progress: weekly/monthly report from real data with honest insufficient-data states", async ({ page }) => {
  await signIn(page, "/progress");
  await expect(page.getByRole("heading", { level: 1, name: "Progress" })).toBeVisible();
  await expect(page.getByText("Study time per day")).toBeVisible();
  for (const skill of ["Speaking fluency", "Listening comprehension", "Pronunciation (intelligibility)", "Vocabulary activation", "Grammar accuracy", "Naturalness", "Response speed"]) {
    await expect(page.getByRole("heading", { name: skill })).toBeVisible();
  }
  if (process.env.MOCK_FIXTURE) {
    // 3 speaking assessments exist in the fixture → a trend; other skills have none.
    await expect(page.getByRole("img", { name: /Speaking fluency trend/ })).toBeVisible();
    await page.getByText("Show as table").click();
    await expect(page.getByRole("table")).toBeVisible();
  } else {
    await expect(page.getByText("Insufficient data").first()).toBeVisible();
    await expect(page.getByText("No practice recorded in this period")).toBeVisible();
  }
  await page.getByRole("link", { name: "Month" }).click();
  await expect(page).toHaveURL(/range=month/);
  await expect(page.getByText("Monthly report", { exact: false })).toBeVisible();
});
