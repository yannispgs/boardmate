import { randomInt } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { signInternalToken } from "@/lib/mcp/internal-token";

import {
  anonClient,
  authedClient,
  createTestUser,
  deleteTestUser,
  serviceClient,
  type TestUser,
} from "./client";

// The login pass: Boardmate's server deposits one, with the server secret,
// just before each call that opens a session. Without the secret nothing is
// deposited; a blocked IP gets no pass; an unknown address learns nothing.

const SECRET = "local-login-pass-secret";

let user: TestUser;
// A documentation address (RFC 5737), unique to this run so a leftover row of
// another run can never collide.
const blockedIp = `198.51.100.${randomInt(1, 255)}`;

function issue(
  overrides: Partial<{ p_secret: string; p_email: string; p_ip: string }> = {},
) {
  return anonClient().rpc("issue_login_pass", {
    p_secret: SECRET,
    p_via: "test",
    p_email: user.email,
    p_auth_code: null as unknown as string,
    p_ip: "127.0.0.1",
    p_country: "FR",
    p_city: "Paris",
    p_user_agent: "vitest",
    ...overrides,
  });
}

async function passesOf(userId: string) {
  const { data, error } = await serviceClient()
    .from("login_passes")
    .select("*")
    .eq("user_id", userId)
    .order("id");
  if (error) {
    throw error;
  }

  return data;
}

async function refusalsOf(userId: string) {
  const { data, error } = await serviceClient()
    .from("app_refusals")
    .select("id")
    .eq("user_id", userId);
  if (error) {
    throw error;
  }

  return data;
}

beforeAll(async () => {
  user = await createTestUser({ admin: false });
  // Signing in consumed a pass: start these tests from none.
  await serviceClient().from("login_passes").delete().eq("user_id", user.id);
});

afterAll(async () => {
  await serviceClient().from("login_passes").delete().eq("user_id", user.id);
  await serviceClient().from("app_refusals").delete().eq("user_id", user.id);
  await serviceClient().from("blocked_ips").delete().eq("ip", blockedIp);
  await deleteTestUser(user.id);
});

describe("issue_login_pass", () => {
  it("refuses a wrong secret", async () => {
    const { error } = await issue({ p_secret: "wrong-secret" });

    expect(error?.code).toBe("42501");
    expect(await passesOf(user.id)).toHaveLength(0);
  });

  it('returns "unknown" for an address with no account', async () => {
    const { data, error } = await issue({
      p_email: `nobody_${Date.now()}@example.com`,
    });

    expect(error).toBeNull();
    expect(data).toBe("unknown");
  });

  it('returns "ok" and stores a pass expiring in 60 s', async () => {
    // The address is matched whatever its case.
    const { data, error } = await issue({ p_email: user.email.toUpperCase() });

    expect(error).toBeNull();
    expect(data).toBe("ok");
    const passes = await passesOf(user.id);
    expect(passes).toHaveLength(1);
    const [pass] = passes;
    expect(
      new Date(pass.expires_at).getTime() -
        new Date(String(pass.created_at)).getTime(),
    ).toBe(60_000);
    expect(pass.consumed_at).toBeNull();
    expect(pass.via).toBe("test");
    expect(pass.country).toBe("FR");
    expect(pass.city).toBe("Paris");
    expect(pass.user_agent).toBe("vitest");
    expect(String(pass.ip)).toBe("127.0.0.1");
  });

  it('returns "blocked_ip" when the IP is blocked, and stores nothing', async () => {
    const { error: blockErr } = await serviceClient()
      .from("blocked_ips")
      .insert({ ip: blockedIp, reason: "test" });
    expect(blockErr).toBeNull();
    const before = (await passesOf(user.id)).length;

    const { data, error } = await issue({ p_ip: blockedIp });

    expect(error).toBeNull();
    expect(data).toBe("blocked_ip");
    expect(await passesOf(user.id)).toHaveLength(before);
  });
});

describe("report_app_refusal", () => {
  it("refuses a wrong secret", async () => {
    const { error } = await anonClient().rpc("report_app_refusal", {
      p_secret: "wrong-secret",
      p_email: user.email,
      p_auth_code: null as unknown as string,
    });

    expect(error?.code).toBe("42501");
    expect(await refusalsOf(user.id)).toHaveLength(0);
  });

  it("records a refusal for the account", async () => {
    const { error } = await anonClient().rpc("report_app_refusal", {
      p_secret: SECRET,
      p_email: user.email,
      p_auth_code: null as unknown as string,
    });

    expect(error).toBeNull();
    expect(await refusalsOf(user.id)).toHaveLength(1);
  });
});

describe("revoke_login_pass", () => {
  function revoke(overrides: Partial<{ p_secret: string; p_ip: string }> = {}) {
    return anonClient().rpc("revoke_login_pass", {
      p_secret: SECRET,
      p_email: user.email,
      p_auth_code: null as unknown as string,
      p_ip: "127.0.0.1",
      ...overrides,
    });
  }

  it("refuses a wrong secret", async () => {
    const { error } = await revoke({ p_secret: "wrong" });

    expect(error?.code).toBe("42501");
  });

  it("kills the live passes from the visitor's IP, keeps another IP's", async () => {
    await serviceClient().from("login_passes").delete().eq("user_id", user.id);
    expect(await issue()).toMatchObject({ data: "ok", error: null });
    expect(await issue({ p_ip: "192.0.2.61" })).toMatchObject({
      data: "ok",
      error: null,
    });

    expect(await revoke()).toMatchObject({ error: null });

    const passes = await passesOf(user.id);
    expect(
      passes.map(p => ({ ip: p.ip, consumed: p.consumed_at !== null })),
    ).toEqual([
      { ip: "127.0.0.1", consumed: true },
      { ip: "192.0.2.61", consumed: false },
    ]);
    // Killed, not used: no session attached.
    expect(passes[0].session_id).toBeNull();
  });

  it("is silent for an address with no account", async () => {
    const { error } = await anonClient().rpc("revoke_login_pass", {
      p_secret: SECRET,
      p_email: "personne@example.com",
      p_auth_code: null as unknown as string,
      p_ip: "127.0.0.1",
    });

    expect(error).toBeNull();
  });
});

describe("is_ip_blocked_for_server", () => {
  it("refuses a wrong secret", async () => {
    const { error } = await anonClient().rpc("is_ip_blocked_for_server", {
      p_secret: "wrong-secret",
      p_ip: blockedIp,
    });

    expect(error?.code).toBe("42501");
  });

  it("tells a blocked IP from a free one", async () => {
    await serviceClient()
      .from("blocked_ips")
      .upsert({ ip: blockedIp, reason: "test" });
    const ask = (ip: string) =>
      anonClient().rpc("is_ip_blocked_for_server", {
        p_secret: SECRET,
        p_ip: ip,
      });

    expect(await ask(blockedIp)).toMatchObject({ data: true, error: null });
    expect(await ask("192.0.2.1")).toMatchObject({ data: false, error: null });
  });
});

describe("owner and private tables", () => {
  it("is_owner is false for a fresh account", async () => {
    const { data, error } = await authedClient(user.accessToken).rpc(
      "is_owner",
    );

    expect(error).toBeNull();
    expect(data).toBe(false);
  });

  it.each(["login_passes", "security_incidents", "blocked_ips"] as const)(
    "authenticated cannot read %s",
    async table => {
      // A row exists, so an empty answer could hide a leak: demand the refusal.
      expect(await issue()).toMatchObject({ data: "ok", error: null });
      const { error } = await authedClient(user.accessToken)
        .from(table)
        .select("*");

      expect(error?.code).toBe("42501");
    },
  );
});

describe("connector token", () => {
  it("refuses the connector token", async () => {
    const db = authedClient(signInternalToken(user.id));

    for (const result of [
      await db.rpc("is_owner"),
      await db.rpc("issue_login_pass", {
        p_secret: SECRET,
        p_via: "test",
        p_email: user.email,
        p_auth_code: null as unknown as string,
        p_ip: "127.0.0.1",
        p_country: "FR",
        p_city: "Paris",
        p_user_agent: "vitest",
      }),
      await db.rpc("report_app_refusal", {
        p_secret: SECRET,
        p_email: user.email,
        p_auth_code: null as unknown as string,
      }),
      await db.rpc("is_ip_blocked_for_server", {
        p_secret: SECRET,
        p_ip: "127.0.0.1",
      }),
      await db.rpc("revoke_login_pass", {
        p_secret: SECRET,
        p_email: user.email,
        p_auth_code: null as unknown as string,
        p_ip: "127.0.0.1",
      }),
    ]) {
      expect(result.error?.code).toBe("BMMCP");
    }
  });
});
