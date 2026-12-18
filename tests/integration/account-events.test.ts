import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { signInternalToken } from "@/lib/mcp/internal-token";

import {
  anonClient,
  authedClient,
  createTestUser,
  deleteTestUser,
  depositLoginPass,
  serviceClient,
  type TestUser,
} from "./client";
import { connectorToken } from "./connector";

// « Mon compte » › Journal: what happened on the account — sign-ins, address
// changes, devices signed out, Claude connections — read back by the account
// itself, never another one's, and never with the IP.

const PASSWORD = "test-password-123456";

function sessionIdOf(jwt: string): string {
  return JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString())
    .session_id;
}

async function signIn(email: string) {
  await depositLoginPass(email);
  const { data, error } = await anonClient().auth.signInWithPassword({
    email,
    password: PASSWORD,
  });
  if (error || !data.session) {
    throw error ?? new Error("no session");
  }

  return {
    accessToken: data.session.access_token,
    sessionId: sessionIdOf(data.session.access_token),
  };
}

/** The account's events of one kind, as stored (service: setup reads only). */
async function eventsOf(userId: string, kind: string) {
  const { data, error } = await serviceClient()
    .from("account_events")
    .select("*")
    .eq("user_id", userId)
    .eq("kind", kind)
    .order("id");
  if (error) {
    throw error;
  }

  return data;
}

let a: TestUser;
let b: TestUser;
const clientIds: string[] = [];

beforeAll(async () => {
  // Admin: a Claude connection needs `mcp.use`.
  a = await createTestUser();
  b = await createTestUser({ admin: false });
});

afterAll(async () => {
  const service = serviceClient();
  // No foreign key to `auth.users`: the journal outlives the account.
  await service.from("account_events").delete().in("user_id", [a.id, b.id]);
  await service.from("mcp_clients").delete().in("id", clientIds);
  await deleteTestUser(a.id);
  await deleteTestUser(b.id);
});

describe("events written", () => {
  it("a sign-in writes one login event for its session", async () => {
    const login = await signIn(a.email);

    const logins = await eventsOf(a.id, "login");
    expect(logins.filter(e => e.session_id === login.sessionId)).toHaveLength(
      1,
    );
  });

  it("revoke_my_session writes session_revoked, by self", async () => {
    const other = await signIn(a.email);

    const { error } = await authedClient(a.accessToken).rpc(
      "revoke_my_session",
      { p_session: other.sessionId },
    );

    expect(error).toBeNull();
    const revoked = await eventsOf(a.id, "session_revoked");
    expect(revoked).toEqual([
      expect.objectContaining({
        session_id: other.sessionId,
        detail: { by: "self" },
      }),
    ]);
  });

  it("a refused revocation writes nothing", async () => {
    const before = await eventsOf(a.id, "session_revoked");

    const { error } = await authedClient(a.accessToken).rpc(
      "revoke_my_session",
      { p_session: sessionIdOf(b.accessToken) },
    );

    expect(error?.code).toBe("BMNOF");
    expect(await eventsOf(a.id, "session_revoked")).toHaveLength(before.length);
  });

  it("an address change writes email_changed, from and to", async () => {
    const user = await createTestUser({ admin: false });
    const to = `moved_${user.email}`;
    try {
      const service = serviceClient();
      // Another column changing is not an address change.
      await service.auth.admin.updateUserById(user.id, {
        user_metadata: { touched: true },
      });
      expect(await eventsOf(user.id, "email_changed")).toEqual([]);

      const { error } = await service.auth.admin.updateUserById(user.id, {
        email: to,
      });

      expect(error).toBeNull();
      expect(await eventsOf(user.id, "email_changed")).toEqual([
        expect.objectContaining({ detail: { from: user.email, to } }),
      ]);
    } finally {
      await serviceClient()
        .from("account_events")
        .delete()
        .eq("user_id", user.id);
      await deleteTestUser(user.id);
    }
  });

  it("a Claude connection writes mcp_connected once, not on refresh", async () => {
    const made = await connectorToken(a.accessToken);
    clientIds.push(made.clientId);

    const rotated = await anonClient().rpc("mcp_refresh", {
      p_refresh_token: made.refreshToken,
      p_client_id: made.clientId,
    });

    expect(rotated.error).toBeNull();
    expect(await eventsOf(a.id, "mcp_connected")).toHaveLength(1);
  });

  it("revoke_my_mcp_connection writes mcp_revoked, once per family", async () => {
    // Its own account (admin: a connection needs `mcp.use`): counts start at 0.
    const user = await createTestUser();
    try {
      const made = await connectorToken(user.accessToken);
      clientIds.push(made.clientId);
      const db = authedClient(user.accessToken);
      const family = (await db.rpc("my_mcp_connections")).data?.[0]
        ?.family as string;

      const first = await db.rpc("revoke_my_mcp_connection", {
        p_family: family,
      });
      expect(first.error).toBeNull();
      expect(await eventsOf(user.id, "mcp_revoked")).toHaveLength(1);

      // Already cut off: nothing left to revoke, nothing new to journal.
      const again = await db.rpc("revoke_my_mcp_connection", {
        p_family: family,
      });
      expect(again.error).toBeNull();
      expect(await eventsOf(user.id, "mcp_revoked")).toHaveLength(1);
    } finally {
      await serviceClient()
        .from("account_events")
        .delete()
        .eq("user_id", user.id);
      await deleteTestUser(user.id);
    }
  });

  it("revoke_my_other_sessions journals each device it signs out", async () => {
    const user = await createTestUser({ admin: false });
    try {
      const current = sessionIdOf(user.accessToken);
      const others = [await signIn(user.email), await signIn(user.email)];
      const db = authedClient(user.accessToken);

      const { error } = await db.rpc("revoke_my_other_sessions");

      expect(error).toBeNull();
      expect((await db.rpc("my_sessions")).data?.map(row => row.id)).toEqual([
        current,
      ]);
      const revoked = await eventsOf(user.id, "session_revoked");
      expect(revoked.map(e => e.session_id).sort()).toEqual(
        others.map(o => o.sessionId).sort(),
      );
      for (const event of revoked) {
        expect(event.detail).toEqual({ by: "self" });
      }
    } finally {
      await serviceClient()
        .from("account_events")
        .delete()
        .eq("user_id", user.id);
      await deleteTestUser(user.id);
    }
  });
});

describe("my_account_events", () => {
  it("lists the caller's own events, most recent first, without the IP", async () => {
    await signIn(b.email);

    const { data, error } = await authedClient(a.accessToken).rpc(
      "my_account_events",
    );

    expect(error).toBeNull();
    const own = await serviceClient()
      .from("account_events")
      .select("id")
      .eq("user_id", a.id)
      .order("occurred_at", { ascending: false })
      .order("id", { ascending: false });
    expect(data?.map(row => row.id)).toEqual(own.data?.map(row => row.id));
    expect(data?.length).toBeGreaterThan(0);
    for (const row of data ?? []) {
      expect(row).not.toHaveProperty("ip");
      expect(row.detail).not.toHaveProperty("ip");
      expect(row).not.toHaveProperty("user_id");
    }
  });

  it("never hands back an IP kept in detail", async () => {
    const { data: inserted } = await serviceClient()
      .from("account_events")
      .insert({
        user_id: a.id,
        kind: "account_blocked",
        detail: { by: "owner", ip: "203.0.113.9" },
      })
      .select("id")
      .single();

    const { data } = await authedClient(a.accessToken).rpc("my_account_events");

    expect(data?.find(row => row.id === inserted?.id)?.detail).toEqual({
      by: "owner",
    });
  });

  it("caps the list at p_limit", async () => {
    const { data, error } = await authedClient(a.accessToken).rpc(
      "my_account_events",
      { p_limit: 1 },
    );

    expect(error).toBeNull();
    expect(data).toHaveLength(1);
  });

  it("refuses the connector token and the anonymous caller", async () => {
    const connector = authedClient(signInternalToken(a.id));
    expect((await connector.rpc("my_account_events")).error?.code).toBe(
      "BMMCP",
    );
    expect((await connector.rpc("revoke_my_other_sessions")).error?.code).toBe(
      "BMMCP",
    );

    const anon = await anonClient().rpc("my_account_events");
    expect(anon.error).not.toBeNull();
    expect(
      (await anonClient().rpc("revoke_my_other_sessions")).error,
    ).not.toBeNull();
  });
});
