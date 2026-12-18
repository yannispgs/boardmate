import { resolve } from "node:path";

import { defineConfig } from "vitest/config";

export default defineConfig({
  // Resolve the `@/*` path alias from tsconfig (native in Vite 7+).
  resolve: {
    tsconfigPaths: true,
    // `server-only` throws outside a React Server bundle; Next.js resolves it
    // to an empty module on the server, and so do the tests.
    alias: {
      "server-only": resolve("node_modules/server-only/empty.js"),
    },
  },
  test: {
    name: "unit",
    // Pure-logic tests (domain, config validation) — no DOM needed.
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
