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
  "/(_next/static/.*|_next/image|favicon[.]ico|icon[.]svg|manifest[.]webmanifest|pwa/.*|sounds/.*|api/csp-report)";

const nextConfig: NextConfig = {
  // No need to tell which framework answers.
  poweredByHeader: false,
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
