import type { NextConfig } from "next";

import { staticSecurityHeaders } from "./src/lib/security/http-headers";

const nextConfig: NextConfig = {
  // No need to tell which framework answers.
  poweredByHeader: false,
  // Security headers on every response, static files included. The full
  // Content-Security-Policy (report-only) carries a per-request nonce, so the
  // proxy sets it instead (src/proxy.ts).
  headers: () =>
    Promise.resolve([{ source: "/:path*", headers: staticSecurityHeaders() }]),
};

export default nextConfig;
