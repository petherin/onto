// Playwright config for the browser smoke test (make test-e2e, and the CI
// "Browser smoke test" job). It builds and starts the real web server on a
// spare port with a throwaway save file, so the test plays the built-in map and
// never touches data/locations.json.
import { defineConfig, devices } from "@playwright/test";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PORT = 8091;

export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.mjs",
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: "off",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } }],
  webServer: {
    command: "go run ./cmd/web",
    cwd: "../../../..",
    url: `http://127.0.0.1:${PORT}/api/state`,
    timeout: 180_000,
    reuseExistingServer: !process.env.CI,
    env: {
      ONTO_WEB_ADDR: `127.0.0.1:${PORT}`,
      ONTO_DATA_FILE: join(tmpdir(), `onto-e2e-${process.pid}.json`),
    },
  },
});
