import type { NextRequest } from "next/server";

import { requirePublicEnv } from "@/lib/env";
import {
  contentSecurityPolicy,
  reportingEndpoints,
} from "@/lib/security/http-headers";
import { updateSession } from "@/lib/supabase/proxy";

const CSP_REPORT_ONLY = "Content-Security-Policy-Report-Only";

/**
 * Next.js proxy (formerly "middleware", renamed in Next 16). Runs before every
 * matched route to keep the Supabase session fresh and redirect unauthenticated
 * users to the login page.
 *
 * It also sends the report-only Content-Security-Policy, with a fresh nonce
 * each time. The policy goes on the request too: Next.js reads the nonce from
 * it while rendering and puts it on every script of the page.
 */
export async function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const policy = contentSecurityPolicy({
    supabaseUrl: requirePublicEnv().supabaseUrl,
    pathname: request.nextUrl.pathname,
    nonce,
    dev: process.env.NODE_ENV === "development",
  });
  request.headers.set(CSP_REPORT_ONLY, policy);

  const response = await updateSession(request);
  response.headers.set(CSP_REPORT_ONLY, policy);
  response.headers.set("Reporting-Endpoints", reportingEndpoints());

  return response;
}

export const config = {
  matcher: [
    /*
     * Match every path except static assets and PWA icons, so auth redirects
     * never block CSS/JS/images:
     * - _next/static, _next/image
     * - favicon.ico, icon.svg, manifest.webmanifest
     * - any image or audio file
     * - api/csp-report: browsers post violation reports there anonymously, and
     *   it must stay cheap (no session check)
     */
    "/((?!_next/static|_next/image|favicon.ico|icon.svg|manifest.webmanifest|api/csp-report|.*[.](?:png|jpg|jpeg|gif|svg|webp|mp3|wav|ogg|m4a)$).*)",
  ],
};
