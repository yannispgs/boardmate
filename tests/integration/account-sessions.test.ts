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

// « Mon compte »: the signed-in account reads its own roles and sessions, and
// may sign out its other sessions — never someone else's, never the one in use.

const PASSWORD = "test-password-123456";

interface Login {
  accessToken: string;
  refreshToken: string;
  sessionId: string;
}

function sessionIdOf(jwt: string): string {
  return JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString())
    .session_id;
}

async function signIn(email: string): Promise<Login> {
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
    refreshToken: data.session.refresh_token,
    sessionId: sessionIdOf(data.session.access_token),
  };
}

let a: TestUser;
let b: TestUser;
let aLogins: Login[];
let bLogins: Login[];

beforeAll(async () => {
  a = await createTestUser({ admin: false });
  b = await createTestUser({ admin: false });
  // `createTestUser` already opened one session each; open a second.
  aLogins = [await signIn(a.email), await signIn(a.email)];
  bLogins = [await signIn(b.email), await signIn(b.email)];
});

afterAll(async () => {
  await deleteTestUser(a.id);
  await deleteTestUser(b.id);
});

describe("my_sessions / revoke_my_session", () => {
  it("lists only the caller's sessions and marks the current one", async () => {
    const { data, error } = await authedClient(aLogins[0].accessToken).rpc(
      "my_sessions",
    );

    expect(error).toBeNull();
    const ids = (data ?? []).map(row => row.id);
    expect(ids).toEqual(expect.arrayContaining(aLogins.map(l => l.sessionId)));
    expect(ids).not.toContain(bLogins[0].sessionId);
    expect(ids).not.toContain(bLogins[1].sessionId);
    expect((data ?? []).filter(row => row.current)).toHaveLength(1);
    expect((data ?? []).find(row => row.current)?.id).toBe(
      aLogins[0].sessionId,
    );
  });

  it("refuses to revoke the current session", async () => {
    const db = authedClient(aLogins[0].accessToken);
    const before = (await db.rpc("my_sessions")).data ?? [];

    const { error } = await db.rpc("revoke_my_session", {
      p_session: aLogins[0].sessionId,
    });

    expect(error?.code).toBe("BMCUR");
    expect((await db.rpc("my_sessions")).data).toHaveLength(before.length);
  });

  it("refuses to revoke a session of another account", async () => {
    const { error } = await authedClient(aLogins[0].accessToken).rpc(
      "revoke_my_session",
      { p_session: bLogins[1].sessionId },
    );

    expect(error?.code).toBe("BMNOF");
    const { data } = await authedClient(bLogins[0].accessToken).rpc(
      "my_sessions",
    );
    expect(data?.map(row => row.id)).toEqual(
      expect.arrayContaining(bLogins.map(l => l.sessionId)),
    );
  });

  it("revokes another session of the caller", async () => {
    const db = authedClient(aLogins[0].accessToken);
    const before = (await db.rpc("my_sessions")).data ?? [];

    const { error } = await db.rpc("revoke_my_session", {
      p_session: aLogins[1].sessionId,
    });

    expect(error).toBeNull();
    const after = (await db.rpc("my_sessions")).data ?? [];
    expect(after).toHaveLength(before.length - 1);
    expect(after.map(row => row.id)).not.toContain(aLogins[1].sessionId);

    const refreshed = await anonClient().auth.refreshSession({
      refresh_token: aLogins[1].refreshToken,
    });
    expect(refreshed.error).not.toBeNull();
  });
});

describe("my_roles", () => {
  it("lists the roles the account really holds", async () => {
    const service = serviceClient();
    const holder = await createTestUser({ admin: false });
    const bare = await createTestUser({ admin: false });
    const admin = await createTestUser();
    let roleId: string | undefined;
    try {
      const { data: role } = await service
        .from("roles")
        .insert({ key: `my-roles-${Date.now()}`, label: "Mon compte test" })
        .select("id, label")
        .single();
      roleId = role?.id;
      await service
        .from("user_roles")
        .insert({ user_id: holder.id, role_id: role?.id as string });

      const held = await authedClient(holder.accessToken).rpc("my_roles");
      expect(held.error).toBeNull();
      expect(held.data).toEqual([
        expect.objectContaining({ id: role?.id, label: role?.label }),
      ]);

      expect(
        (await authedClient(bare.accessToken).rpc("my_roles")).data,
      ).toEqual([]);

      // A simulation narrows what the app allows, not what the account is.
      const db = authedClient(admin.accessToken);
      const started = await db.rpc("start_role_simulation", {
        p_role_ids: [role?.id as string],
      });
      expect(started.error).toBeNull();
      const real = await db.rpc("my_roles");
      expect(real.data?.map(row => row.label)).toEqual(["Administrateur"]);
    } finally {
      await authedClient(admin.accessToken).rpc("stop_role_simulation");
      if (roleId) {
        await service.from("roles").delete().eq("id", roleId);
      }
      await deleteTestUser(holder.id);
      await deleteTestUser(bare.id);
      await deleteTestUser(admin.id);
    }
  });
});

describe("connector token", () => {
  it("refuses the connector token", async () => {
    const db = authedClient(signInternalToken(a.id));

    for (const result of [
      await db.rpc("my_roles"),
      await db.rpc("my_sessions"),
      await db.rpc("revoke_my_session", { p_session: bLogins[0].sessionId }),
    ]) {
      expect(result.error?.code).toBe("BMMCP");
    }
  });
});
