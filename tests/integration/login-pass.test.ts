import { randomInt } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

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

beforeAll(async () => {
  user = await createTestUser({ admin: false });
});

afterAll(async () => {
  await serviceClient().from("login_passes").delete().eq("user_id", user.id);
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
      // Seed a row so an empty answer means "refused", not "nothing there".
      await issue();
      const { data, error } = await authedClient(user.accessToken)
        .from(table)
        .select("*");

      if (error) {
        expect(error.code).toBe("42501");
      } else {
        expect(data).toHaveLength(0);
      }
    },
  );
});
