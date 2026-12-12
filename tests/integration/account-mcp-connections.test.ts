import { createHash } from "node:crypto";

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
import { connectorToken } from "./connector";

// « Mon compte »: the account lists and revokes its own Claude consents — each
// one a token family — and never sees or touches another account's.

let a: TestUser;
let b: TestUser;
const clientIds: string[] = [];

async function consent(user: TestUser) {
  const made = await connectorToken(user.accessToken);
  clientIds.push(made.clientId);

  return made;
}

async function familyOf(accessToken: string): Promise<string> {
  const hash = createHash("sha256").update(accessToken).digest("hex");
  const { data, error } = await serviceClient()
    .from("mcp_tokens")
    .select("family")
    .eq("hash", hash)
    .single();
  if (error) {
    throw error;
  }

  return data.family;
}

async function resolves(accessToken: string): Promise<boolean> {
  const { data } = await anonClient().rpc("mcp_resolve_token", {
    p_access_token: accessToken,
  });

  return Boolean(data);
}

beforeAll(async () => {
  a = await createTestUser();
  b = await createTestUser();
});

afterAll(async () => {
  await deleteTestUser(a.id);
  await deleteTestUser(b.id);
  await serviceClient().from("mcp_clients").delete().in("id", clientIds);
});

describe("my_mcp_connections", () => {
  it("lists one row per live consent, named after its client", async () => {
    await consent(a);
    await consent(a);

    const mine = await authedClient(a.accessToken).rpc("my_mcp_connections");
    expect(mine.error).toBeNull();
    expect(mine.data).toHaveLength(2);
    expect(mine.data?.map(row => row.client_name)).toEqual([
      "Claude intégration",
      "Claude intégration",
    ]);
    expect(
      new Date(mine.data?.[0].last_used_at ?? 0).getTime(),
    ).toBeGreaterThanOrEqual(
      new Date(mine.data?.[1].last_used_at ?? 0).getTime(),
    );

    const theirs = await authedClient(b.accessToken).rpc("my_mcp_connections");
    expect(theirs.data).toEqual([]);
  });

  it("still lists a consent whose refresh token was rotated", async () => {
    const c = await createTestUser();
    try {
      const made = await consent(c);
      const rotated = await anonClient().rpc("mcp_refresh", {
        p_refresh_token: made.refreshToken,
        p_client_id: made.clientId,
      });
      expect(rotated.error).toBeNull();

      const { data } = await authedClient(c.accessToken).rpc(
        "my_mcp_connections",
      );
      expect(data).toHaveLength(1);
      expect(data?.[0].family).toBe(await familyOf(made.token));
    } finally {
      await deleteTestUser(c.id);
    }
  });

  it("drops a consent with no live refresh token", async () => {
    const c = await createTestUser();
    try {
      const made = await consent(c);
      const family = await familyOf(made.token);
      const { error } = await serviceClient()
        .from("mcp_tokens")
        .update({ expires_at: new Date(Date.now() - 1000).toISOString() })
        .eq("family", family)
        .eq("kind", "refresh");
      expect(error).toBeNull();

      const { data } = await authedClient(c.accessToken).rpc(
        "my_mcp_connections",
      );
      expect(data).toEqual([]);
    } finally {
      await deleteTestUser(c.id);
    }
  });
});

describe("revoke_my_mcp_connection", () => {
  it("revokes a consent: its tokens no longer resolve", async () => {
    const c = await createTestUser();
    try {
      const made = await consent(c);
      const family = await familyOf(made.token);
      expect(await resolves(made.token)).toBe(true);

      const db = authedClient(c.accessToken);
      const revoked = await db.rpc("revoke_my_mcp_connection", {
        p_family: family,
      });
      expect(revoked.error).toBeNull();

      expect(await resolves(made.token)).toBe(false);
      const { data } = await db.rpc("my_mcp_connections");
      expect(data).toEqual([]);
    } finally {
      await deleteTestUser(c.id);
    }
  });

  it("refuses to revoke another account's consent", async () => {
    const made = await consent(b);
    const family = await familyOf(made.token);

    const { error } = await authedClient(a.accessToken).rpc(
      "revoke_my_mcp_connection",
      { p_family: family },
    );
    expect(error?.code).toBe("BMNOF");
    expect(await resolves(made.token)).toBe(true);
  });
});

describe("the connector token", () => {
  it("refuses the connector token", async () => {
    const db = authedClient(signInternalToken(a.id));

    const list = await db.rpc("my_mcp_connections");
    expect(list.error?.code).toBe("BMMCP");

    const revoke = await db.rpc("revoke_my_mcp_connection", {
      p_family: "00000000-0000-0000-0000-000000000000",
    });
    expect(revoke.error?.code).toBe("BMMCP");
  });
});
