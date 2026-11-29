import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

const PAGES = ["/dashboard", "/session", "/speaking", "/listening", "/shadowing", "/vocabulary", "/vocabulary?mode=review", "/progress", "/history", "/settings"];

test("no serious accessibility violations (WCAG 2 A/AA) on main pages", async ({ page }) => {
  const scan = async (label: string) => {
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    const bad = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(bad.map((v) => `${label}: ${v.id} (${v.nodes.length}) ${v.nodes[0]?.target}`)).toEqual([]);
  };
  await page.goto("/login");
  await scan("/login");
  await signIn(page);
  for (const p of PAGES) {
    await page.goto(p);
    await page.waitForLoadState("networkidle");
    await scan(p);
  }
});

test("unknown pages show a helpful 404", async ({ page }) => {
  await signIn(page);
  await page.goto("/history/00000000-0000-4000-8000-000000000000");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
});
