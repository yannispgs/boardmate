import type { NextConfig } from "next";

import {
  staticContentPolicy,
  staticSecurityHeaders,
} from "./src/lib/security/http-headers";

/**
 * The paths the proxy skips (the `matcher` of src/proxy.ts, the other way
 * round; proxy.test.ts checks they agree).
 */
const PROXY_SKIPPED =
  "/(_next/static/.*|_next/image|favicon[.]ico|icon[.]svg|manifest[.]webmanifest|pwa/.*|sounds/.*|api/csp-report|api/version)";

const nextConfig: NextConfig = {
  // No need to tell which framework answers.
  poweredByHeader: false,
  // The commit the app is built from, baked into its code: an open page
  // compares it with what `/api/version` answers. Vercel names it; the e2e,
  // which have no Vercel, set it themselves. Unknown, nothing is compared.
  env: {
    NEXT_PUBLIC_BUILD_ID:
      process.env.NEXT_PUBLIC_BUILD_ID ||
      process.env.VERCEL_GIT_COMMIT_SHA ||
      "",
  },
  // Security headers on every response, static files included. The pages'
  // Content-Security-Policy carries a per-request nonce, so the proxy sets it
  // (src/proxy.ts). It must never be set here too: on Vercel (not under `next
  // start`) this one would replace the proxy's before the page renders, no
  // script would get the nonce and the browser would block them all.
  headers: () =>
    Promise.resolve([
      { source: "/:path*", headers: staticSecurityHeaders() },
      {
        source: PROXY_SKIPPED,
        headers: [
          { key: "Content-Security-Policy", value: staticContentPolicy() },
        ],
      },
    ]),
};

export default nextConfig;
