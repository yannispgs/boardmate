import { defineConfig, devices } from "@playwright/test";

import { localStack } from "./tests/e2e/utils/local-env";
import { signingKey } from "./tests/integration/env";

/**
 * E2E configuration. Runs a handful of real browser journeys against a locally
 * built app wired to the **local Supabase stack** (`supabase start`) — never a
 * hosted project, mirroring the integration suite. The `setup` project performs
 * one real OTP login (via the mail catcher) and saves the session; the browser
 * project reuses it so the other journeys stay fast.
 */

const { url, anonKey } = localStack();

const PORT = 3000;
const baseURL = `http://127.0.0.1:${PORT}`;

/** Persisted authenticated session, produced by `auth.setup.ts`. */
const storageState = "tests/e2e/.auth/user.json";

export default defineConfig({
  testDir: "./tests/e2e",
  // One worker: the suite is small and shares a single authenticated user and
  // one local database, so serial execution keeps it deterministic.
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  // No retry, on CI either: a test that only passes the second time is an
  // intermittent failure, and a retry would turn it green and hide it.
  retries: 0,
  reporter: process.env.CI ? [["html", { open: "never" }], ["list"]] : "list",
  // Server Actions can be slow on the first cold request after `next start`,
  // so allow generous time for steps to settle.
  timeout: 90_000,
  expect: { timeout: 15_000 },

  use: {
    baseURL,
    // No retry anywhere, so a failure that does not come back when re-run
    // alone — the rare ones — would leave nothing to read: keep the trace of
    // every failed test instead.
    trace: "retain-on-failure",
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    // The suite plays under reduced motion, for two reasons and neither of them
    // is accessibility. A fade in flight makes Playwright click where a button
    // was rather than where it is, so animating the app would have made every
    // journey a coin toss. And it is a real setting a real phone may have on,
    // so this is the path that ships to somebody — worth being the default one
    // under test. The one journey about the fades themselves turns it back on.
    contextOptions: { reducedMotion: "reduce" },
  },

  projects: [
    { name: "setup", testMatch: /\.setup\.ts$/ },
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], storageState },
      dependencies: ["setup"],
    },
    // WebKit (Safari/iOS engine) runs only in the non-blocking full suite. It's
    // the one that reproduces the iOS-specific quirks Chromium hides (timer
    // throttling, GPU-composited SVG repaints), so it earns its place there.
    {
      name: "webkit",
      use: { ...devices["Desktop Safari"], storageState },
      dependencies: ["setup"],
    },
  ],

  webServer: {
    command: "yarn build && yarn start",
    url: baseURL,
    timeout: 180_000,
    reuseExistingServer: !process.env.CI,
    env: {
      NEXT_PUBLIC_SUPABASE_URL: url,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: anonKey,
      // The commit Vercel would name: without one the page never asks whether
      // it has fallen behind (update-banner.spec.ts).
      NEXT_PUBLIC_BUILD_ID: "e2e-build",
      // What `/api/mcp` signs its internal token with: `MCP_SIGNING_KEY` when
      // set, else the local stack's own key (`supabase/signing_keys.json`,
      // created by `yarn supabase:key`).
      MCP_SIGNING_KEY: signingKey,
      // What the server presents to the login gate's RPCs to deposit login
      // passes: the local stack's seeded test value (not a real secret).
      LOGIN_PASS_SECRET:
        process.env.LOGIN_PASS_SECRET ?? "local-login-pass-secret",
    },
  },
});
