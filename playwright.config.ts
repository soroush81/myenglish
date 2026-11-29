import { defineConfig, devices } from "@playwright/test";

const MOCK_PORT = 54329;
const APP_PORT = 3100;

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: `http://localhost:${APP_PORT}`,
    trace: "off",
    permissions: ["microphone"],
    // Chromium's fake microphone so voice flows can be tested headlessly.
    launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] },
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] }, testIgnore: /gpt-live-webrtc|gemini-live/ },
    { name: "mobile", use: { ...devices["Pixel 7"] }, testIgnore: /gpt-live-webrtc|gemini-live/ },
    // App instance with a placeholder OPENAI_API_KEY so live mode renders; OpenAI is replaced in-browser.
    { name: "webrtc", use: { ...devices["Desktop Chrome"], baseURL: `http://localhost:${APP_PORT + 1}` }, testMatch: /gpt-live-webrtc|gemini-live/ },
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
    {
      command: `npx next dev -p ${APP_PORT + 1}`,
      port: APP_PORT + 1,
      reuseExistingServer: true,
      timeout: 120_000,
      env: {
        NEXT_PUBLIC_SUPABASE_URL: `http://localhost:${MOCK_PORT}`,
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_only",
        OPENAI_API_KEY: "sk-placeholder-e2e-never-sent",
        GEMINI_API_KEY: "placeholder-e2e-never-sent",
        NEXT_DIST_DIR: ".next-e2e-live",
        NEXT_TELEMETRY_DISABLED: "1",
      },
    },
  ],
});
