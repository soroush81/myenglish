import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("daily session: block stepper, pause/resume, and the 8-part daily report", async ({ page }) => {
  await page.route("**/api/practice/**", (route) => route.fulfill({ json: { id: "66666666-6666-4666-8666-666666666666", recordedSeconds: 0 } }));
  await signIn(page, "/session?block=recall");
  await expect(page.getByRole("heading", { level: 1, name: "Today's session" })).toBeVisible();
  const steps = page.getByRole("list", { name: "Session blocks" }).getByRole("link");
  await expect(steps).toHaveCount(5);
  await expect(steps.nth(4)).toHaveAttribute("aria-current", "step");

  await page.getByRole("button", { name: "Pause" }).click();
  await expect(page.getByText("Paused. Time isn't counted until you resume.")).toBeVisible();
  await page.getByRole("button", { name: "Resume" }).click();
  await expect(page.getByText("Paused.")).toBeHidden();

  await page.getByRole("link", { name: "Daily report" }).click();
  for (const t of ["What we practiced", "Important mistakes", "Useful expressions", "Speaking performance", "Listening performance", "Weak areas", "Recommended review", "Tomorrow's suggested topic"]) {
    await expect(page.getByRole("heading", { name: t })).toBeVisible();
  }
});

test("every block opens its real activity inside the session", async ({ page }) => {
  await signIn(page, "/session?block=listening");
  await expect(page.getByRole("button", { name: "Start exercise" })).toBeVisible();
  await page.getByRole("list", { name: "Session blocks" }).getByRole("link", { name: /Shadowing/ }).click();
  await expect(page.getByRole("button", { name: "Record yourself" })).toBeVisible();
});
