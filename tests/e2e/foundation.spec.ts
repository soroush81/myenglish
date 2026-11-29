import { expect, test, type Page } from "@playwright/test";

async function signIn(page: Page) {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login/);
  await page.getByLabel("Email").fill("learner@example.test");
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

test("redirects to login, signs in, and shows today's session", async ({ page }) => {
  await signIn(page);
  await expect(page.getByRole("heading", { name: /Ready to talk/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /(Start|Continue today's|Resume) session/ }).first()).toBeVisible();
  await expect(page.getByText("Daily progress")).toBeVisible();
  for (const title of ["Weekly streak", "Speaking progress", "Listening progress", "Upcoming reviews", "Recent mistakes", "Vocabulary learned"]) {
    await expect(page.getByText(title, { exact: true })).toBeVisible();
  }
});

test("shows honest empty states instead of invented numbers", async ({ page }) => {
  test.skip(Boolean(process.env.MOCK_FIXTURE), "empty-account test");
  await signIn(page);
  await expect(page.getByText("Insufficient data")).toHaveCount(2);
  await expect(page.getByText("No mistakes recorded yet")).toBeVisible();
  await expect(page.getByText("Your library is empty")).toBeVisible();
  await expect(page.getByText("0m / 1h 00m · 0%")).toBeVisible();
});

test("has no horizontal overflow and every section is reachable", async ({ page, isMobile }) => {
  await signIn(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  for (const [path, heading] of [
    ["/speaking", "Speaking with Alex"], ["/listening", "Listening Lab"], ["/shadowing", "Shadowing"],
    ["/vocabulary", "Expression library"], ["/progress", "Progress"], ["/history", "History"],
    ["/session", "Daily session"], ["/settings", "Settings"],
  ]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
  }
  if (isMobile) {
    await page.getByRole("button", { name: "Open menu" }).click();
    await expect(page.getByRole("dialog").getByRole("link", { name: "Progress" })).toBeVisible();
  }
});
