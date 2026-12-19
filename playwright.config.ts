import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests drive two independent browser contexts against a running
 * Blink instance backed by real Firebase and LiveKit projects.
 * Chromium's fake media device produces a test tone, which lets the tests
 * verify that audio actually flows between the two guests.
 */
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 90_000,
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: process.env.BLINK_BASE_URL ?? "http://localhost:3000",
    trace: "retain-on-failure",
    launchOptions: {
      args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"],
    },
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], permissions: ["microphone", "clipboard-read", "clipboard-write"] } }],
  webServer: process.env.BLINK_BASE_URL
    ? undefined
    : { command: "npm run dev", url: "http://localhost:3000", reuseExistingServer: true, timeout: 120_000 },
});
