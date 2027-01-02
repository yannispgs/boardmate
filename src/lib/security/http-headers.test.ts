import { describe, expect, it } from "vitest";

import {
  CSP_REPORT_PATH,
  contentSecurityPolicy,
  reportingEndpoints,
  staticContentPolicy,
  staticSecurityHeaders,
} from "./http-headers";

function directives(policy: string): Map<string, string> {
  return new Map(
    policy.split("; ").map(directive => {
      const [name, ...sources] = directive.split(" ");

      return [name, sources.join(" ")];
    }),
  );
}

const HOSTED = {
  supabaseUrl: "https://abcd.supabase.co",
  pathname: "/",
  nonce: "bm9uY2U=",
  dev: false,
};

describe("staticSecurityHeaders", () => {
  it("forbids framing, sniffing and plain HTTP, and trims the referrer", () => {
    const headers = new Map(
      staticSecurityHeaders().map(({ key, value }) => [key, value]),
    );

    expect(headers.get("X-Frame-Options")).toBe("DENY");
    expect(headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(headers.get("Referrer-Policy")).toBe(
      "strict-origin-when-cross-origin",
    );
    expect(headers.get("Strict-Transport-Security")).toBe(
      "max-age=63072000; includeSubDomains; preload",
    );
  });

  it("keeps the app out of search engines", () => {
    expect(staticSecurityHeaders()).toContainEqual({
      key: "X-Robots-Tag",
      value: "noindex",
    });
  });

  it("disables unused features but keeps the clipboard and wake lock", () => {
    const policy =
      staticSecurityHeaders().find(({ key }) => key === "Permissions-Policy")
        ?.value ?? "";

    expect(policy).toContain("camera=()");
    expect(policy).toContain("microphone=()");
    expect(policy).toContain("geolocation=()");
    expect(policy).not.toContain("clipboard");
    expect(policy).not.toContain("wake-lock");
    expect(policy).not.toContain("autoplay");
  });
});

describe("staticContentPolicy", () => {
  const policy = directives(staticContentPolicy());

  it("falls back to the app's own files, and refuses framing", () => {
    expect(policy.get("default-src")).toBe("'self'");
    expect(policy.get("object-src")).toBe("'none'");
    expect(policy.get("base-uri")).toBe("'none'");
    expect(policy.get("form-action")).toBe("'none'");
    expect(policy.get("frame-ancestors")).toBe("'none'");
  });

  it("reports nothing", () => {
    expect(policy.has("report-uri")).toBe(false);
    expect(policy.has("report-to")).toBe(false);
  });

  it("allows no inline script and carries no nonce", () => {
    expect(policy.has("script-src")).toBe(false);
    expect(staticContentPolicy()).not.toContain("nonce");
  });
});

describe("contentSecurityPolicy", () => {
  it("allows only nonced scripts and what they load", () => {
    const policy = directives(contentSecurityPolicy(HOSTED));

    expect(policy.get("script-src")).toBe(
      "'self' 'nonce-bm9uY2U=' 'strict-dynamic'",
    );
    expect(policy.get("object-src")).toBe("'none'");
    expect(policy.get("base-uri")).toBe("'self'");
    expect(policy.get("form-action")).toBe("'self'");
    expect(policy.get("frame-ancestors")).toBe("'none'");
  });

  it("adds 'unsafe-eval' in development only", () => {
    const policy = directives(contentSecurityPolicy({ ...HOSTED, dev: true }));

    expect(policy.get("script-src")).toBe(
      "'self' 'nonce-bm9uY2U=' 'strict-dynamic' 'unsafe-eval'",
    );
  });

  it("reaches a hosted Supabase over https and wss", () => {
    const policy = directives(
      contentSecurityPolicy({
        ...HOSTED,
        supabaseUrl: "https://abcd.supabase.co/",
      }),
    );

    expect(policy.get("connect-src")).toBe(
      "'self' https://abcd.supabase.co wss://abcd.supabase.co https:",
    );
    expect(policy.get("img-src")).toBe(
      "'self' data: blob: https://abcd.supabase.co https:",
    );
  });

  it("reaches the local stack over http and ws", () => {
    const policy = directives(
      contentSecurityPolicy({
        ...HOSTED,
        supabaseUrl: "http://127.0.0.1:54321",
      }),
    );

    expect(policy.get("connect-src")).toBe(
      "'self' http://127.0.0.1:54321 ws://127.0.0.1:54321 https:",
    );
  });

  it("lets the OAuth consent form lead to a registrable redirect URI", () => {
    const policy = directives(
      contentSecurityPolicy({ ...HOSTED, pathname: "/oauth/authorize" }),
    );

    expect(policy.get("form-action")).toBe(
      "'self' https: http://localhost:* http://127.0.0.1:*",
    );
  });

  it("reports to the report route, both ways", () => {
    const policy = directives(contentSecurityPolicy(HOSTED));

    expect(policy.get("report-uri")).toBe(CSP_REPORT_PATH);
    expect(policy.get("report-to")).toBe("csp-endpoint");
    expect(reportingEndpoints()).toBe(`csp-endpoint="${CSP_REPORT_PATH}"`);
  });
});
