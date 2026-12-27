import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { anonClient } from "./client";
import { localSql } from "./db";
import { localSupabaseEnv } from "./env";

// The rate limit as the server asks for it: locked by the server secret, its
// limits fixed in the database. Then the app's own wrapper, called as the auth
// actions call it.

let requestHeaders = new Headers();
vi.mock("next/headers", () => ({
  headers: async () => requestHeaders,
}));

const SECRET = "local-login-pass-secret";
const LIMITED = /^Trop de tentatives\. Réessaie dans /;

const clients: string[] = [];

/** A client no other test (or run) counts under. */
function uniqueClient(): string {
  const client = `test-${crypto.randomUUID()}`;
  clients.push(client);

  return client;
}

function enforce(client: string, secret = SECRET, action = "auth") {
  return anonClient().rpc("enforce_rate_limit", {
    p_secret: secret,
    p_action: action,
    p_client: client,
  });
}

async function hit(client: string) {
  const { data, error } = await enforce(client);

  expect(error).toBeNull();

  return data?.[0];
}

/** SQL for the row a client is counted under. */
function rowOf(client: string, action = "auth"): string {
  return `key = '${action}:' || encode(extensions.hmac('${client}', '${SECRET}', 'sha256'), 'hex')`;
}

afterAll(() => {
  for (const client of clients) {
    localSql(`delete from public.auth_rate_limits
      where ${rowOf(client)} or ${rowOf(client, "mcp-register")}
        or key = 'auth:${client}'`);
  }
});

describe("enforce_rate_limit", () => {
  it("refuses a caller without the server secret, counting nothing", async () => {
    const client = uniqueClient();

    for (const secret of ["", "wrong", null as unknown as string]) {
      const { data, error } = await enforce(client, secret);

      expect(error?.code).toBe("42501");
      expect(data).toBeNull();
    }

    expect(
      localSql(
        `select count(*) from public.auth_rate_limits where ${rowOf(client)}`,
      ),
    ).toBe("0");
  });

  it("refuses an unknown action and a missing client", async () => {
    const unknown = await enforce(uniqueClient(), SECRET, "other");
    const missing = await enforce(null as unknown as string);

    expect(unknown.error?.code).toBe("22023");
    expect(missing.error?.code).toBe("22023");
  });

  it("takes no threshold or duration from the caller", async () => {
    const { error } = await anonClient().rpc("enforce_rate_limit", {
      p_secret: SECRET,
      p_action: "auth",
      p_client: uniqueClient(),
      p_max: 1000,
    } as never);

    // PostgREST finds no function with that argument.
    expect(error?.code).toBe("PGRST202");
  });

  it("allows 5 requests, then blocks for 5 minutes", async () => {
    const client = uniqueClient();
    for (let i = 1; i <= 5; i++) {
      expect((await hit(client))?.allowed).toBe(true);
    }

    const sixth = await hit(client);

    expect(sixth?.allowed).toBe(false);
    expect(sixth?.retry_after_s).toBe(300);
    expect((await hit(client))?.allowed).toBe(false);
  });

  it("counts registrations apart, 10 a minute", async () => {
    const client = uniqueClient();
    const allowed: (boolean | undefined)[] = [];
    for (let i = 1; i <= 11; i++) {
      const { data } = await enforce(client, SECRET, "mcp-register");
      allowed.push(data?.[0].allowed);
    }

    expect(allowed).toEqual([...Array(10).fill(true), false]);
    expect((await hit(client))?.allowed).toBe(true);
  });

  it("never blocks registrations for more than 5 minutes", async () => {
    const client = uniqueClient();
    await enforce(client, SECRET, "mcp-register");
    localSql(`update public.auth_rate_limits
      set count = 10, violations = 15, window_start = now()
      where ${rowOf(client, "mcp-register")}`);

    const { data } = await enforce(client, SECRET, "mcp-register");

    expect(data?.[0]).toEqual({ allowed: false, retry_after_s: 300 });
  });

  it("starts a fresh count once the minute is over", async () => {
    const client = uniqueClient();
    for (let i = 1; i <= 5; i++) {
      await hit(client);
    }
    localSql(`update public.auth_rate_limits
      set window_start = now() - interval '61 seconds' where ${rowOf(client)}`);

    expect((await hit(client))?.allowed).toBe(true);
  });

  it("doubles the block on each offence, up to a day", async () => {
    const client = uniqueClient();
    await hit(client);

    for (const [violations, block] of [
      [1, 600],
      [2, 1200],
      [15, 86_400],
    ]) {
      localSql(`update public.auth_rate_limits
        set count = 5, violations = ${violations}, window_start = now(),
            blocked_until = null
        where ${rowOf(client)}`);

      expect((await hit(client))?.retry_after_s).toBe(block);
    }
  });

  it("cannot be blocked or reset through the open function", async () => {
    const client = uniqueClient();
    // A stranger blocks the client's plain key for a day.
    const planted = await anonClient().rpc("check_auth_rate_limit", {
      p_key: `auth:${client}`,
      p_max: 0,
      p_base_block_s: 86_400,
    });

    expect(planted.data?.[0].allowed).toBe(false);

    for (let i = 1; i <= 5; i++) {
      expect((await hit(client))?.allowed).toBe(true);
    }
    expect((await hit(client))?.allowed).toBe(false);

    // The blocked client restarts its plain count: still blocked here.
    await anonClient().rpc("check_auth_rate_limit", {
      p_key: `auth:${client}`,
      p_window_s: 0,
    });

    expect((await hit(client))?.allowed).toBe(false);
  });
});

describe("authRateLimitError", () => {
  beforeEach(() => {
    const { url, anonKey } = localSupabaseEnv();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", url);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", anonKey);
    vi.stubEnv("LOGIN_PASS_SECRET", SECRET);
    vi.stubEnv("VERCEL_ENV", "production");
    requestHeaders = new Headers({ "x-forwarded-for": uniqueClient() });

    return () => {
      vi.unstubAllEnvs();
      vi.restoreAllMocks();
    };
  });

  async function attempts(count: number) {
    const { authRateLimitError } = await import("@/lib/auth/rate-limit");
    const answers: (string | null)[] = [];
    for (let i = 1; i <= count; i++) {
      answers.push(await authRateLimitError());
    }

    return answers;
  }

  it("lets 5 attempts through, then says how long to wait", async () => {
    const answers = await attempts(6);

    expect(answers.slice(0, 5)).toEqual([null, null, null, null, null]);
    expect(answers[5]).toMatch(LIMITED);
    expect(answers[5]).toContain("5 min");
  });

  it("counts through the locked function, not under the plain IP", async () => {
    const client = requestHeaders.get("x-forwarded-for") ?? "";

    await attempts(1);

    expect(
      localSql(
        `select count from public.auth_rate_limits where ${rowOf(client)}`,
      ),
    ).toBe("1");
  });

  it("answers a registration too many with 429 and the wait", async () => {
    localSql(`insert into public.auth_rate_limits (key, count, window_start)
      select 'mcp-register:' || encode(extensions.hmac(
        '${requestHeaders.get("x-forwarded-for")}', '${SECRET}', 'sha256'), 'hex'),
        10, now()`);
    const { POST } = await import("@/app/api/oauth/register/route");

    const response = await POST(
      new Request("http://localhost:3000/api/oauth/register", {
        method: "POST",
        body: "{}",
      }),
    );

    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("300");
    expect(await response.json()).toEqual({ error: "temporarily_unavailable" });
  });

  it("never throttles outside production", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");

    expect((await attempts(7)).every(answer => answer === null)).toBe(true);
  });

  it.each([
    ["missing", ""],
    ["wrong", "wrong"],
  ])("fails open and logs when the secret is %s", async (_case, secret) => {
    vi.stubEnv("LOGIN_PASS_SECRET", secret);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    expect((await attempts(6)).every(answer => answer === null)).toBe(true);
    expect(log).toHaveBeenCalledTimes(6);
  });
});
