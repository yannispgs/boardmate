import type { NextRequest } from "next/server";

import { requirePublicEnv } from "@/lib/env";
import {
  contentSecurityPolicy,
  reportingEndpoints,
} from "@/lib/security/http-headers";
import { updateSession } from "@/lib/supabase/proxy";

const CSP = "Content-Security-Policy";

/**
 * Next.js proxy (formerly "middleware", renamed in Next 16). Runs before every
 * matched route to keep the Supabase session fresh and redirect unauthenticated
 * users to the login page.
 *
 * It also sends the Content-Security-Policy, with a fresh nonce each time. The
 * policy goes on the request too: Next.js reads the nonce from it while
 * rendering and puts it on every script of the page.
 */
export async function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const policy = contentSecurityPolicy({
    supabaseUrl: requirePublicEnv().supabaseUrl,
    pathname: request.nextUrl.pathname,
    nonce,
    dev: process.env.NODE_ENV === "development",
  });
  request.headers.set(CSP, policy);

  const response = await updateSession(request);
  response.headers.set(CSP, policy);
  response.headers.set("Reporting-Endpoints", reportingEndpoints());

  return response;
}

export const config = {
  matcher: [
    /*
     * Match every path except static files, so auth redirects never block
     * CSS/JS/images:
     * - _next/static, _next/image
     * - favicon.ico, icon.svg, manifest.webmanifest, pwa/, sounds/
     * - api/csp-report: browsers post violation reports there anonymously, and
     *   it must stay cheap (no session check)
     * - api/version: every open page asks it, signed in or not, and it only
     *   names the deployed commit
     *
     * Named one by one, not by extension: any other path renders a page, even
     * one ending in `.png` (a 404, a dynamic route), and a page needs the
     * nonce. next.config.ts sends its own Content-Security-Policy on exactly
     * these paths: change both together (proxy.test.ts checks they agree).
     */
    "/((?!(?:_next/static/.*|_next/image|favicon[.]ico|icon[.]svg|manifest[.]webmanifest|pwa/.*|sounds/.*|api/csp-report|api/version)$).*)",
  ],
};
