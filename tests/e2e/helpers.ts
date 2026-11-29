import { expect, type Page } from "@playwright/test";

export async function signIn(page: Page, path = "/dashboard") {
  await page.goto(path);
  await expect(page).toHaveURL(/\/login/);
  await page.getByLabel("Email").fill("learner@example.test");
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(new RegExp(path.replace("?", "\\?")));
}

/** Pick the voice provider through the real Settings form (both keys are configured on the webrtc test server). */
export async function chooseVoiceProvider(page: Page, provider: "openai" | "gemini") {
  await page.goto("/settings");
  await page.getByLabel("Who powers Alex's voice?").selectOption(provider);
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
}
