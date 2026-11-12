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
  // Each test's browser is a traveller of its own, with a game of its own
  // on the server, so the tests can run side by side. But every page opens
  // on the walkable world, drawn on the CPU here (no GPU): on CI's runner two
  // at once starve each other, so there they run one at a time.
  fullyParallel: true,
  workers: process.env.CI ? 1 : undefined,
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
      ONTO_BESTS_FILE: join(tmpdir(), `onto-e2e-bests-${process.pid}.json`),
      ONTO_JOURNAL_FILE: join(tmpdir(), `onto-e2e-journal-${process.pid}.json`),
      ONTO_DB_FILE: join(tmpdir(), `onto-e2e-${process.pid}.db`),
      // Every test is a new traveller.
      ONTO_NEW_PLAYERS_PER_HOUR: "1000",
      // Every reality move known from the start: the tests take rifts of all
      // kinds (learning them is covered by the Go and unit tests).
      ONTO_UNLOCK_ALL: "1",
      // A fixed quest (Q2 of home, then one simulation deep), so the tests
      // don't hang on the day's expedition; the expedition test sets out on
      // that itself.
      ONTO_QUEST: [
        "onto://Classical/Origin/Local/Q2/Milky_Way/Solar_System/Earth/United_Kingdom/Yorkshire/Leeds/Home@Human",
        "onto://Classical/Origin/Local/Q0/Milky_Way/Solar_System/Earth/United_Kingdom/Yorkshire/Leeds/Home/sim:1@Human",
      ].join(","),
    },
  },
});
