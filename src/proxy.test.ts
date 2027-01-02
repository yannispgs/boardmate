import { readdirSync } from "node:fs";
import { join, relative } from "node:path";

import type { NextConfig } from "next";
import {
  unstable_doesMiddlewareMatch,
  unstable_getResponseFromNextConfig,
} from "next/experimental/testing/server";
import { NextRequest, NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import nextConfig from "../next.config";

// Which response carries which Content-Security-Policy. The session check is
// stood in for: only the headers around it are under test.

vi.mock("@/lib/env", () => ({
  requirePublicEnv: () => ({
    supabaseUrl: "https://abcd.supabase.co",
    supabaseAnonKey: "anon",
  }),
}));

const session = vi.hoisted(() => ({
  request: undefined as NextRequest | undefined,
}));

vi.mock("@/lib/supabase/proxy", () => ({
  updateSession: async (request: NextRequest) => {
    session.request = request;

    return NextResponse.next({ request });
  },
}));

const { config, proxy } = await import("./proxy");

const CSP = "content-security-policy";
const ORIGIN = "https://www.board-mate.app";

/** The address of every file of `public/`. */
const publicFiles = readdirSync("public", {
  recursive: true,
  withFileTypes: true,
})
  .filter(entry => entry.isFile())
  .map(entry => `/${relative("public", join(entry.parentPath, entry.name))}`);

/** What `next.config.ts` alone puts on the response for `path`. */
async function configHeaders(path: string): Promise<Headers> {
  const response = await unstable_getResponseFromNextConfig({
    url: `${ORIGIN}${path}`,
    nextConfig: nextConfig as NextConfig,
  });

  return response.headers;
}

const seenByProxy = (path: string) =>
  unstable_doesMiddlewareMatch({ config, url: `${ORIGIN}${path}` });

describe("one Content-Security-Policy per response", () => {
  it.each([
    "/",
    "/login",
    "/oauth/authorize",
    "/games/42/play",
    "/api/mcp",
    "/.well-known/oauth-authorization-server",
    "/no-such-page",
    // Looks like a file, renders a page: a 404, or a dynamic route.
    "/no-such-file.png",
    "/boardgames/x.png",
    "/icon.svgx",
    "/favicon.ico/x",
    "/api/csp-report/x",
    "/api/version/x",
  ])("comes from the proxy alone on %s", async path => {
    const headers = await configHeaders(path);

    expect(seenByProxy(path)).toBe(true);
    // Never both: on Vercel the config's header would replace the one the
    // page reads its nonce from, and every script would be blocked.
    expect(headers.get(CSP)).toBeNull();
    expect(headers.get("x-frame-options")).toBe("DENY");
  });

  it.each([
    "/_next/static/chunks/app.js",
    "/_next/static/media/font.woff2",
    "/_next/image",
    "/favicon.ico",
    "/icon.svg",
    "/manifest.webmanifest",
    "/api/csp-report",
    "/api/version",
    ...publicFiles,
  ])("comes from next.config.ts alone on %s", async path => {
    const headers = await configHeaders(path);

    expect(seenByProxy(path)).toBe(false);
    expect(headers.get(CSP)).toContain("default-src 'self'");
    expect(headers.get("x-frame-options")).toBe("DENY");
  });
});

describe("proxy", () => {
  beforeEach(() => {
    session.request = undefined;
  });

  it("enforces the policy whose nonce the page is given", async () => {
    const response = await proxy(new NextRequest(`${ORIGIN}/players`));
    const policy = response.headers.get(CSP);

    expect(policy).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic';/);
    expect(session.request?.headers.get(CSP)).toBe(policy);
    expect(response.headers.has(`${CSP}-report-only`)).toBe(false);
    expect(response.headers.get("reporting-endpoints")).toContain(
      "/api/csp-report",
    );
  });

  it("draws a new nonce each time, whatever policy the visitor sends", async () => {
    const visit = () =>
      proxy(
        new NextRequest(ORIGIN, {
          headers: { [CSP]: "script-src 'nonce-chosen'" },
        }),
      );
    const [first, second] = [await visit(), await visit()];

    expect(session.request?.headers.get(CSP)).not.toContain("chosen");
    expect(first.headers.get(CSP)).not.toBe(second.headers.get(CSP));
  });
});
