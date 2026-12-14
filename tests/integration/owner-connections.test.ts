import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { signInternalToken } from "@/lib/mcp/internal-token";

import {
  anonClient,
  authedClient,
  createTestUser,
  deleteTestUser,
  depositLoginPass,
  insertMcpConnection,
  serviceClient,
  type TestUser,
} from "./client";
import { localSql } from "./db";

// Administration › Connexions: the owner — and only the owner — sees every
// open session of every account and acts on them (sign out, block, unblock).
// Every action lands in the journal of the account it targets.

const PASSWORD = "test-password-123456";
const HOUR = 3_600_000;

function sessionIdOf(jwt: string): string {
  return JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString())
    .session_id;
}

/** Signs in with a pass, as the app does; the error is returned, not thrown. */
async function signIn(email: string) {
  await depositLoginPass(email);
  const { data, error } = await anonClient().auth.signInWithPassword({
    email,
    password: PASSWORD,
  });

  return {
    error,
    accessToken: data.session?.access_token ?? "",
    sessionId: data.session ? sessionIdOf(data.session.access_token) : "",
  };
}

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

  // Every detail written here is a flat object of strings.
  return data.map(row => ({
    ...row,
    detail: row.detail as Record<string, string>,
  }));
}

function sessionCount(userId: string): number {
  return Number(
    localSql(`select count(*) from auth.sessions where user_id = '${userId}'`),
  );
}

function bannedUntil(userId: string): Date | null {
  const value = localSql(
    `select coalesce(extract(epoch from banned_until)::text, '') from auth.users where id = '${userId}'`,
  );

  return value ? new Date(Number(value) * 1000) : null;
}

let owner: TestUser;
let admin: TestUser;
let friend: TestUser;
const users: string[] = [];

async function freshUser(): Promise<TestUser> {
  const user = await createTestUser({ admin: false });
  users.push(user.id);

  return user;
}

beforeAll(async () => {
  owner = await createTestUser();
  admin = await createTestUser();
  friend = await createTestUser({ admin: false });
  users.push(owner.id, admin.id, friend.id);

  const { error } = await serviceClient()
    .from("app_owner")
    .insert({ user_id: owner.id });
  // `app_owner` holds one row at most. Files run one at a time
  // (`fileParallelism: false`), so a row here was left behind or belongs to a
  // run in progress elsewhere: fail loudly rather than take it over.
  if (error) {
    throw new Error(`app_owner already holds a row: ${error.message}`);
  }
});

afterAll(async () => {
  const service = serviceClient();
  await service.from("app_owner").delete().eq("user_id", owner.id);
  // No foreign key to `auth.users`: the journal outlives the account.
  await service.from("account_events").delete().in("user_id", users);
  for (const id of users) {
    await deleteTestUser(id);
  }
});

describe("only the owner", () => {
  type Call = (
    c: ReturnType<typeof authedClient>,
  ) => PromiseLike<{ error: { code: string } | null }>;
  const calls: Array<[string, Call]> = [
    ["owner_sessions", c => c.rpc("owner_sessions")],
    [
      "owner_revoke_session",
      c =>
        c.rpc("owner_revoke_session", {
          p_session_id: sessionIdOf(friend.accessToken),
        }),
    ],
    [
      "owner_revoke_all_sessions",
      c => c.rpc("owner_revoke_all_sessions", { p_user_id: friend.id }),
    ],
    [
      "owner_block_account",
      c =>
        c.rpc("owner_block_account", {
          p_user_id: friend.id,
          p_until: new Date(Date.now() + HOUR).toISOString(),
        }),
    ],
    [
      "owner_unblock_account",
      c => c.rpc("owner_unblock_account", { p_user_id: friend.id }),
    ],
  ];

  it.each(calls)(
    "%s refuses an administrator who is not the owner (BMOWN)",
    async (_name, call) => {
      const { error } = await call(authedClient(admin.accessToken));

      expect(error?.code).toBe("BMOWN");
      expect(bannedUntil(friend.id)).toBeNull();
      expect(sessionCount(friend.id)).toBeGreaterThan(0);
    },
  );

  it.each(calls)(
    "%s refuses the connector token, even the owner's (BMMCP)",
    async (_name, call) => {
      // The internal JWT the MCP route signs once it has resolved Claude's
      // token: what reaches PostgREST under the connector.
      const { error } = await call(authedClient(signInternalToken(owner.id)));

      expect(error?.code).toBe("BMMCP");
      expect(sessionCount(friend.id)).toBeGreaterThan(0);
    },
  );

  it.each(calls)(
    "%s is not even executable by an anonymous caller (42501)",
    async (_name, call) => {
      const { error } = await call(anonClient());

      expect(error?.code).toBe("42501");
      expect(sessionCount(friend.id)).toBeGreaterThan(0);
    },
  );
});

describe("owner_sessions", () => {
  it("lists every account's sessions, with the pass's IP and place", async () => {
    const { data, error } = await authedClient(owner.accessToken).rpc(
      "owner_sessions",
    );

    expect(error).toBeNull();
    const mine = data?.find(
      r => r.session_id === sessionIdOf(owner.accessToken),
    );
    const theirs = data?.find(
      r => r.session_id === sessionIdOf(friend.accessToken),
    );
    expect(mine).toMatchObject({ user_id: owner.id, email: owner.email });
    expect(theirs).toMatchObject({
      user_id: friend.id,
      email: friend.email,
      ip: "127.0.0.1",
      ip_verified: true,
      country: "FR",
      banned_until: null,
    });
    expect(theirs?.created_at).toBeTruthy();
    expect(theirs?.last_active_at).toBeTruthy();
  });

  it("a session without a pass shows Supabase's IP, unverified", async () => {
    const user = await freshUser();
    const sessionId = sessionIdOf(user.accessToken);
    // As a session opened before the gate went live: approved, with no pass.
    localSql(
      `update public.approved_sessions set pass_id = null where session_id = '${sessionId}';
       update auth.sessions set ip = '198.51.100.7' where id = '${sessionId}';`,
    );

    const { data } = await authedClient(owner.accessToken).rpc(
      "owner_sessions",
    );

    expect(data?.find(r => r.session_id === sessionId)).toMatchObject({
      ip: "198.51.100.7",
      ip_verified: false,
      country: null,
      city: null,
    });
  });
});

describe("signing out", () => {
  it("owner_revoke_session closes one session and journals it, by owner", async () => {
    const user = await freshUser();
    const other = await signIn(user.email);

    const { error } = await authedClient(owner.accessToken).rpc(
      "owner_revoke_session",
      { p_session_id: other.sessionId },
    );

    expect(error).toBeNull();
    expect(sessionCount(user.id)).toBe(1);
    expect(await eventsOf(user.id, "session_revoked")).toEqual([
      expect.objectContaining({
        session_id: other.sessionId,
        detail: { by: "owner" },
      }),
    ]);
  });

  it("owner_revoke_session on an unknown session answers BMNOF", async () => {
    const { error } = await authedClient(owner.accessToken).rpc(
      "owner_revoke_session",
      { p_session_id: crypto.randomUUID() },
    );

    expect(error?.code).toBe("BMNOF");
  });

  it("owner_revoke_all_sessions closes them all, one event each", async () => {
    const user = await freshUser();
    const second = await signIn(user.email);

    const { data, error } = await authedClient(owner.accessToken).rpc(
      "owner_revoke_all_sessions",
      { p_user_id: user.id },
    );

    expect(error).toBeNull();
    expect(data).toBe(2);
    expect(sessionCount(user.id)).toBe(0);
    const events = await eventsOf(user.id, "session_revoked");
    expect(events.map(e => e.session_id).sort()).toEqual(
      [sessionIdOf(user.accessToken), second.sessionId].sort(),
    );
    expect(events.every(e => e.detail.by === "owner")).toBe(true);
  });
});

describe("blocking", () => {
  it("the owner's own account cannot be blocked (BMOWB)", async () => {
    const { error } = await authedClient(owner.accessToken).rpc(
      "owner_block_account",
      { p_user_id: owner.id, p_until: "infinity" },
    );

    expect(error?.code).toBe("BMOWB");
    expect(bannedUntil(owner.id)).toBeNull();
    expect(sessionCount(owner.id)).toBeGreaterThan(0);
  });

  it.each([
    ["30 minutes", new Date(Date.now() + HOUR / 2).toISOString()],
    ["2 hours", new Date(Date.now() + 2 * HOUR).toISOString()],
    ["an hour ago", new Date(Date.now() - HOUR).toISOString()],
  ])(
    "a duration off the list (%s) is refused (22023)",
    async (_label, until) => {
      const user = await freshUser();

      const { error } = await authedClient(owner.accessToken).rpc(
        "owner_block_account",
        { p_user_id: user.id, p_until: until },
      );

      expect(error?.code).toBe("22023");
      expect(bannedUntil(user.id)).toBeNull();
    },
  );

  it("an unknown account answers BMNOF", async () => {
    const { error } = await authedClient(owner.accessToken).rpc(
      "owner_block_account",
      {
        p_user_id: crypto.randomUUID(),
        p_until: new Date(Date.now() + HOUR).toISOString(),
      },
    );

    expect(error?.code).toBe("BMNOF");
  });

  it("blocked for 1 h: signed out, refused at sign-in, back after unblocking", async () => {
    const user = await freshUser();
    const until = new Date(Date.now() + HOUR);

    const { error } = await authedClient(owner.accessToken).rpc(
      "owner_block_account",
      { p_user_id: user.id, p_until: until.toISOString() },
    );

    expect(error).toBeNull();
    const banned = bannedUntil(user.id);
    expect(Math.abs((banned?.getTime() ?? 0) - until.getTime())).toBeLessThan(
      1000,
    );
    expect(sessionCount(user.id)).toBe(0);
    expect(await eventsOf(user.id, "session_revoked")).toEqual([
      expect.objectContaining({
        session_id: sessionIdOf(user.accessToken),
        detail: { by: "owner" },
      }),
    ]);
    const [blocked] = await eventsOf(user.id, "account_blocked");
    expect(blocked.detail.by).toBe("owner");
    expect(new Date(blocked.detail.until).getTime()).toBe(banned?.getTime());

    // Still listed, with no session, so that it can be unblocked.
    const { data: rows } = await authedClient(owner.accessToken).rpc(
      "owner_sessions",
    );
    const listed = rows?.filter(r => r.user_id === user.id);
    expect(listed).toEqual([
      expect.objectContaining({ session_id: null, email: user.email }),
    ]);
    expect(listed?.[0].banned_until).not.toBeNull();

    const refused = await signIn(user.email);
    expect(refused.error?.code).toBe("user_banned");

    const { error: unblockError } = await authedClient(owner.accessToken).rpc(
      "owner_unblock_account",
      { p_user_id: user.id },
    );

    expect(unblockError).toBeNull();
    expect(bannedUntil(user.id)).toBeNull();
    expect(await eventsOf(user.id, "account_unblocked")).toEqual([
      expect.objectContaining({ detail: { by: "owner" } }),
    ]);
    const back = await signIn(user.email);
    expect(back.error).toBeNull();
  });

  it.each([
    ["24 h", 24 * HOUR],
    ["7 days", 7 * 24 * HOUR],
  ])("%s is accepted", async (_label, span) => {
    const user = await freshUser();

    const { error } = await authedClient(owner.accessToken).rpc(
      "owner_block_account",
      {
        p_user_id: user.id,
        p_until: new Date(Date.now() + span).toISOString(),
      },
    );

    expect(error).toBeNull();
    expect(bannedUntil(user.id)).not.toBeNull();
    await authedClient(owner.accessToken).rpc("owner_unblock_account", {
      p_user_id: user.id,
    });
  });

  // Seven days are 168 absolute hours, give or take a minute: never the 167
  // or 169 that `+ 7 days` gives across a DST change in Europe/Paris.
  it.each([
    ["168 h − 50 s", 168 * HOUR - 50_000, true],
    ["168 h + 50 s", 168 * HOUR + 50_000, true],
    ["168 h + 2 min", 168 * HOUR + 120_000, false],
    ["167 h", 167 * HOUR, false],
    ["169 h", 169 * HOUR, false],
  ])(
    "the 7-day window is 168 h ± 1 min: %s",
    async (_label, span, accepted) => {
      const user = await freshUser();

      const { error } = await authedClient(owner.accessToken).rpc(
        "owner_block_account",
        {
          p_user_id: user.id,
          p_until: new Date(Date.now() + span).toISOString(),
        },
      );

      if (accepted) {
        expect(error).toBeNull();
        await authedClient(owner.accessToken).rpc("owner_unblock_account", {
          p_user_id: user.id,
        });
      } else {
        expect(error?.code).toBe("22023");
      }
      expect(bannedUntil(user.id)).toBeNull();
    },
  );

  it("blocking cuts the account's Claude connections off, journalled by owner", async () => {
    const user = await freshUser();
    const { family, clientId } = await insertMcpConnection(user.id);
    try {
      const { error } = await authedClient(owner.accessToken).rpc(
        "owner_block_account",
        {
          p_user_id: user.id,
          p_until: new Date(Date.now() + HOUR).toISOString(),
        },
      );

      expect(error).toBeNull();
      const { data: tokens } = await serviceClient()
        .from("mcp_tokens")
        .select("revoked_at")
        .eq("family", family);
      expect(tokens).toHaveLength(2);
      expect(tokens?.every(t => t.revoked_at !== null)).toBe(true);
      expect(await eventsOf(user.id, "mcp_revoked")).toEqual([
        expect.objectContaining({ detail: { by: "owner" } }),
      ]);
    } finally {
      await authedClient(owner.accessToken).rpc("owner_unblock_account", {
        p_user_id: user.id,
      });
      await serviceClient().from("mcp_clients").delete().eq("id", clientId);
    }
  });

  it("'infinity' blocks for a hundred years (GoTrue cannot read infinity)", async () => {
    const user = await freshUser();

    const { error } = await authedClient(owner.accessToken).rpc(
      "owner_block_account",
      { p_user_id: user.id, p_until: "infinity" },
    );

    expect(error).toBeNull();
    const banned = bannedUntil(user.id);
    expect(banned?.getTime()).toBeGreaterThan(
      Date.now() + 99 * 365 * 24 * HOUR,
    );
    await authedClient(owner.accessToken).rpc("owner_unblock_account", {
      p_user_id: user.id,
    });
    expect(bannedUntil(user.id)).toBeNull();
  });

  it("unblocking an account that is not blocked journals nothing", async () => {
    const user = await freshUser();

    const { error } = await authedClient(owner.accessToken).rpc(
      "owner_unblock_account",
      { p_user_id: user.id },
    );

    expect(error).toBeNull();
    expect(await eventsOf(user.id, "account_unblocked")).toEqual([]);
  });
});
