import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AccountItemNotFoundError, CurrentSessionError } from "@/lib/domain";
import { signInternalToken } from "@/lib/mcp/internal-token";
import type { Database } from "@/lib/supabase/database.types";
import { createAccountRepository } from "@/lib/supabase/repositories/account";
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

const PASSWORD = "test-password-123456";

function sessionIdOf(jwt: string): string {
  return JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString())
    .session_id;
}

async function signIn(email: string) {
  const client = anonClient();
  await depositLoginPass(email);
  const { data, error } = await client.auth.signInWithPassword({
    email,
    password: PASSWORD,
  });
  if (error || !data.session) {
    throw error ?? new Error("no session");
  }

  return {
    client,
    accessToken: data.session.access_token,
    sessionId: sessionIdOf(data.session.access_token),
  };
}

let user: TestUser;

beforeAll(async () => {
  user = await createTestUser({ admin: false });
});

afterAll(async () => {
  if (user) {
    // No foreign key to `auth.users`: the journal outlives the account.
    await serviceClient()
      .from("account_events")
      .delete()
      .eq("user_id", user.id);
    await deleteTestUser(user.id);
  }
});

describe("account adapter", () => {
  it("maps held roles", async () => {
    const roleId = (
      await serviceClient().from("roles").select("id,label").limit(1).single()
    ).data;
    await serviceClient()
      .from("user_roles")
      .insert({ user_id: user.id, role_id: roleId?.id as string });

    const roles = await createAccountRepository(
      authedClient(user.accessToken),
    ).heldRoles();

    expect(roles).toEqual([
      {
        id: roleId?.id,
        label: roleId?.label,
        description: expect.toSatisfy(
          (d: unknown) => d === null || typeof d === "string",
        ),
      },
    ]);
  });

  it("maps sessions to dates and flags the current one", async () => {
    const { client, sessionId } = await signIn(user.email);
    const sessions = await createAccountRepository(client).sessions();

    const current = sessions.find(s => s.current);
    expect(current?.id).toBe(sessionId);
    expect(sessions.filter(s => s.current)).toHaveLength(1);
    expect(current?.createdAt).toBeInstanceOf(Date);
    expect(current?.lastActiveAt).toBeInstanceOf(Date);
  });

  it("refuses to revoke the current session", async () => {
    const { client, sessionId } = await signIn(user.email);

    await expect(
      createAccountRepository(client).revokeSession(sessionId),
    ).rejects.toBeInstanceOf(CurrentSessionError);
  });

  it("reports an unknown session as not found", async () => {
    const { client } = await signIn(user.email);

    await expect(
      createAccountRepository(client).revokeSession(crypto.randomUUID()),
    ).rejects.toBeInstanceOf(AccountItemNotFoundError);
  });

  it("revokes another session of the account", async () => {
    const { client } = await signIn(user.email);
    const other = await signIn(user.email);
    const repo = createAccountRepository(client);

    await repo.revokeSession(other.sessionId);

    expect((await repo.sessions()).map(s => s.id)).not.toContain(
      other.sessionId,
    );
  });

  it("signOutOthers leaves exactly the current session", async () => {
    const { client, sessionId } = await signIn(user.email);
    await signIn(user.email);
    const repo = createAccountRepository(client);

    await repo.signOutOthers();

    expect((await repo.sessions()).map(s => s.id)).toEqual([sessionId]);
  });

  it("signOutOthers throws when the auth API reports an error", async () => {
    const failing = {
      auth: { signOut: async () => ({ error: new Error("auth down") }) },
    } as unknown as SupabaseClient<Database>;

    await expect(
      createAccountRepository(failing).signOutOthers(),
    ).rejects.toThrow("auth down");
  });

  it("maps connections and reports an unknown family as not found", async () => {
    const { client, accessToken } = await signIn(user.email);
    const { clientId } = await connectorToken(accessToken);
    const repo = createAccountRepository(client);

    const connections = await repo.claudeConnections();
    expect(connections.length).toBeGreaterThan(0);
    expect(connections[0].grantedAt).toBeInstanceOf(Date);
    expect(connections[0].lastUsedAt).toBeInstanceOf(Date);

    await repo.revokeClaudeConnection(connections[0].family);
    expect(await repo.claudeConnections()).toEqual([]);
    await expect(
      repo.revokeClaudeConnection(crypto.randomUUID()),
    ).rejects.toBeInstanceOf(AccountItemNotFoundError);

    await serviceClient().from("mcp_clients").delete().eq("id", clientId);
  });
});

describe("account adapter — journal", () => {
  it("maps the journal, most recent first, with a device label", async () => {
    const { client, sessionId } = await signIn(user.email);
    await serviceClient()
      .from("account_events")
      .update({
        city: "Lyon",
        country: "FR",
        user_agent:
          "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
      })
      .eq("session_id", sessionId);

    const events = await createAccountRepository(client).listMyEvents();

    expect(events[0]).toEqual({
      id: expect.any(Number),
      at: expect.any(Date),
      kind: "login",
      country: "FR",
      city: "Lyon",
      device: "iPhone · Safari",
      detail: {},
    });
    const times = events.map(e => e.at.getTime());
    expect(times).toEqual([...times].sort((x, y) => y - x));
  });
});

describe("account adapter — error mapping", () => {
  it("rethrows a generic Error on an unmapped RPC failure", async () => {
    const repo = createAccountRepository(authedClient(user.accessToken));

    await expect(repo.revokeSession("not-a-uuid")).rejects.toThrow(Error);
    await expect(repo.revokeSession("not-a-uuid")).rejects.not.toBeInstanceOf(
      AccountItemNotFoundError,
    );
  });

  it("rethrows a generic Error under the connector token (BMMCP)", async () => {
    const repo = createAccountRepository(
      authedClient(await signInternalToken(user.id)),
    );

    await expect(repo.sessions()).rejects.toThrow(Error);
    await expect(repo.heldRoles()).rejects.toThrow(Error);
    await expect(repo.claudeConnections()).rejects.toThrow(Error);
    await expect(repo.revokeClaudeConnection("x")).rejects.toThrow(Error);
    await expect(repo.listMyEvents()).rejects.toThrow(Error);
  });
});
