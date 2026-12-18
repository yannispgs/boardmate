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

vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: { getUser: async () => ({ data: { user: null } }) },
  }),
}));

const { updateSession } = await import("./proxy");

/** The value the page will read for `name`, as Next forwards it. */
function forwarded(res: Response, name: string): string | null {
  return res.headers.get(`x-middleware-request-${name}`);
}

beforeEach(() => {
  blocked.value = false;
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
