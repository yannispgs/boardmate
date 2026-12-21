import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { BLOCKED_HEADER } from "@/lib/auth/blocked";

// The proxy's own handling of the « Accès bloqué » header: the database and
// GoTrue are stood in for — the IP check answers what each test says, and no
// one is signed in.

const blocked = vi.hoisted(() => ({ value: false }));

vi.mock("@/lib/auth/login-pass", () => ({
  isIpBlocked: async () => blocked.value,
}));

type CookieWrite = { name: string; value: string; options: object };

/**
 * What GoTrue answers `getUser()`: the user (or none), and the cookies
 * Supabase writes meanwhile — a refreshed session, or the deletion of one
 * GoTrue no longer knows.
 */
const gotrue = vi.hoisted(() => ({
  user: null as { id: string } | null,
  writes: [] as CookieWrite[],
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: (
    _url: string,
    _key: string,
    options: { cookies: { setAll: (cookies: CookieWrite[]) => void } },
  ) => ({
    auth: {
      getUser: async () => {
        if (gotrue.writes.length > 0) {
          options.cookies.setAll(gotrue.writes);
        }

        return { data: { user: gotrue.user } };
      },
    },
  }),
}));

const { updateSession } = await import("./proxy");

/** The value the page will read for `name`, as Next forwards it. */
function forwarded(res: Response, name: string): string | null {
  return res.headers.get(`x-middleware-request-${name}`);
}

beforeEach(() => {
  blocked.value = false;
  gotrue.user = null;
  gotrue.writes = [];
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
});

describe("the « Accès bloqué » header", () => {
  it("is dropped when a visitor sends it on a normal request", async () => {
    const res = await updateSession(
      new NextRequest("http://localhost:3000/login", {
        headers: { [BLOCKED_HEADER]: "1", "x-other": "kept" },
      }),
    );

    expect(forwarded(res, "x-other")).toBe("kept");
    expect(forwarded(res, BLOCKED_HEADER)).toBeNull();
    expect(res.headers.get("x-middleware-override-headers")).not.toContain(
      BLOCKED_HEADER,
    );
  });

  it("is set by the proxy itself for a blocked IP", async () => {
    blocked.value = true;

    const res = await updateSession(
      new NextRequest("http://localhost:3000/players"),
    );

    expect(forwarded(res, BLOCKED_HEADER)).toBe("1");
  });
});

describe("the session cookie", () => {
  const TOKEN = "sb-127-auth-token";

  it("is rewritten when Supabase refreshed the session", async () => {
    gotrue.user = { id: "u1" };
    gotrue.writes = [{ name: TOKEN, value: "fresh", options: {} }];

    const res = await updateSession(
      new NextRequest("http://localhost:3000/players", {
        headers: { cookie: `${TOKEN}=stale` },
      }),
    );

    expect(res.cookies.get(TOKEN)?.value).toBe("fresh");
  });

  // A request that left with the session a code just replaced (a link
  // prefetch, say) reaches the proxy once that session is revoked. Deleting
  // the cookie in its answer would delete the NEW session, which the browser
  // holds by the time the answer lands: the visitor is signed out.
  it("is left alone when the session it carries is gone", async () => {
    gotrue.writes = [{ name: TOKEN, value: "", options: { maxAge: 0 } }];

    const res = await updateSession(
      new NextRequest("http://localhost:3000/login", {
        headers: { cookie: `${TOKEN}=revoked` },
      }),
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toBeNull();
  });
});
