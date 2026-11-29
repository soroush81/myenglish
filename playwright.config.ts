import { defineConfig, devices } from "@playwright/test";

const MOCK_PORT = 54329;
const APP_PORT = 3100;

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  use: { baseURL: `http://localhost:${APP_PORT}`, trace: "off" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: [
    {
      command: `node tests/e2e/mock-supabase.mjs`,
      port: MOCK_PORT,
      reuseExistingServer: true,
      env: { MOCK_FIXTURE: process.env.MOCK_FIXTURE ?? "" },
    },
    {
      command: `npx next dev -p ${APP_PORT}`,
      port: APP_PORT,
      reuseExistingServer: true,
      timeout: 120_000,
      env: {
        NEXT_PUBLIC_SUPABASE_URL: `http://localhost:${MOCK_PORT}`,
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_only",
        NEXT_TELEMETRY_DISABLED: "1",
      },
    },
  ],
});
