import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import {
  anonClient,
  authedClient,
  createTestUser,
  deleteTestUser,
  depositLoginPass,
  serviceClient,
  type TestUser,
} from "./client";
import { dbContainer, localSql } from "./db";
import { localSupabaseEnv } from "./env";

// The login gate: the `custom_access_token` hook refuses any session Supabase
// is about to issue unless Boardmate's server deposited a login pass for that
// account just before. These tests call GoTrue directly, as an intruder holding
// the right password would, and check what the hook let through and recorded.

const PASSWORD = "test-password-123456";
const SECRET = "local-login-pass-secret";
// Local GoTrue takes the session's IP from X-Forwarded-For; every IP of these
// tests is a documentation address (RFC 5737), never the loopback.
const BLOCKED_IP = "203.0.113.7";
const SUITE_IPS = [
  "203.0.113.10",
  "203.0.113.20",
  "203.0.113.21",
  "203.0.113.22",
  "203.0.113.23",
  "203.0.113.24",
  "203.0.113.25",
  "203.0.113.26",
  "203.0.113.27",
  "203.0.113.28",
  "203.0.113.29",
  "203.0.113.30",
  "203.0.113.31",
  "203.0.113.32",
];

/** A pass carrying `ip` as the visitor's address (what Vercel saw). */
async function depositPassFrom(email: string, ip: string | null) {
  const { data, error } = await anonClient().rpc("issue_login_pass", {
    p_secret: SECRET,
    p_via: "test",
    p_email: email,
    p_auth_code: null as unknown as string,
    p_ip: ip as string,
    p_country: "FR",
    p_city: null as unknown as string,
    p_user_agent: "vitest",
  });
  expect({ data, error }).toEqual({ data: "ok", error: null });
}

/** Is `ip` among what `server_ips()` answers (the open pass-approved sessions)? */
function isServerIp(ip: string): boolean {
  return (
    localSql(`select count(*) from public.server_ips() s where s = '${ip}'`) !==
    "0"
  );
}

async function block(ip: string) {
  const { error } = await serviceClient()
    .from("blocked_ips")
    .upsert({ ip, reason: "test" });
  expect(error).toBeNull();
}

interface GoTrueAnswer {
  status: number;
  body: {
    access_token?: string;
    refresh_token?: string;
    msg?: string;
    message?: string;
  };
}

/** A password sign-in straight to GoTrue, bypassing the app. */
async function passwordSignIn(
  email: string,
  headers: Record<string, string> = {},
): Promise<GoTrueAnswer> {
  const { url, anonKey } = localSupabaseEnv();
  const res = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: {
      apikey: anonKey,
      "Content-Type": "application/json",
      "User-Agent": "intrus-test",
      "X-Forwarded-For": "203.0.113.10",
      ...headers,
    },
    body: JSON.stringify({ email, password: PASSWORD }),
  });

  return { status: res.status, body: await res.json() };
}

function sessionIdOf(jwt: string): string {
  return JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString())
    .session_id;
}

/**
 * Runs the deferred reaction on the account's incidents now: past its 45 s
 * grace, and handed back to it (the `afterEach` below marks them processed).
 */
async function reactTo(userId: string) {
  localSql(
    `update public.security_incidents
     set occurred_at = now() - interval '2 minutes', processed_at = null
     where user_id = '${userId}'`,
  );
  const { error } = await serviceClient().rpc("process_security_incidents");
  expect(error).toBeNull();
  await expect
    .poll(
      async () =>
        (await incidentsOf(userId)).every(row => row.processed_at !== null),
      { timeout: 5000, interval: 100 },
    )
    .toBe(true);
}

function isBanned(userId: string): boolean {
  return (
    localSql(
      `select coalesce(banned_until > now(), false) from auth.users where id = '${userId}'`,
    ) === "t"
  );
}

async function incidentsOf(userId: string) {
  const { data, error } = await serviceClient()
    .from("security_incidents")
    .select("*")
    .eq("user_id", userId)
    .order("id");
  if (error) {
    throw error;
  }

  return data;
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

const MAILPIT = "http://127.0.0.1:54324";

/** The sign-in link of the first mail to `email` (it gets only one). */
async function loginLinkTo(email: string): Promise<string> {
  let href = "";
  await expect
    .poll(
      async () => {
        const search = await fetch(
          `${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`,
        );
        const { messages } = (await search.json()) as {
          messages: { ID: string }[];
        };
        if (messages.length === 0) {
          return "";
        }
        const mail = (await (
          await fetch(`${MAILPIT}/api/v1/message/${messages[0].ID}`)
        ).json()) as { HTML: string };
        href =
          /href="([^"]*\/auth\/v1\/verify\?[^"]*)"/i
            .exec(mail.HTML)?.[1]
            ?.replaceAll("&amp;", "&") ?? "";

        return href;
      },
      { timeout: 15_000, interval: 250 },
    )
    .not.toBe("");

  return href;
}

/** The browser's side of PKCE: it keeps the verifier between the request
 * and the exchange. */
function pkceBrowser() {
  const { url, anonKey } = localSupabaseEnv();
  const store = new Map<string, string>();
  const browser = createClient(url, anonKey, {
    auth: {
      flowType: "pkce",
      persistSession: true,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storage: {
        getItem: key => store.get(key) ?? null,
        setItem: (key, value) => {
          store.set(key, value);
        },
        removeItem: key => {
          store.delete(key);
        },
      },
    },
  });

  return { browser, store };
}

/** A link asked for and clicked: the PKCE code it lands on /auth/callback with. */
async function clickedLinkCode(email: string, browser: SupabaseClient) {
  const { error } = await browser.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: false },
  });
  expect(error).toBeNull();
  const click = await fetch(await loginLinkTo(email), { redirect: "manual" });
  const code = new URL(
    click.headers.get("location") ?? "",
    localSupabaseEnv().url,
  ).searchParams.get("code");
  expect(code).toBeTruthy();

  return code ?? "";
}

const users: TestUser[] = [];

/** A fresh account, already holding one approved session (its token). */
async function freshUser(): Promise<TestUser> {
  const user = await createTestUser({ admin: false });
  users.push(user);

  return user;
}

// The `security-incidents` cron job reacts to unprocessed incidents older than
// 45 s (ban, blocked IP). Each test's incidents are marked processed as soon as
// it ends, so the job never acts on them, however long the run takes.
afterEach(async () => {
  if (users.length === 0) {
    return;
  }
  const { error } = await serviceClient()
    .from("security_incidents")
    .update({ processed_at: new Date().toISOString() })
    .in(
      "user_id",
      users.map(user => user.id),
    )
    .is("processed_at", null);
  if (error) {
    throw error;
  }
});

afterAll(async () => {
  const db = serviceClient();
  // Every IP this suite signs in from, in case a block was left on one.
  await db
    .from("blocked_ips")
    .delete()
    .in("ip", [BLOCKED_IP, ...SUITE_IPS]);
  for (const user of users) {
    await db.from("security_incidents").delete().eq("user_id", user.id);
    await db.from("account_events").delete().eq("user_id", user.id);
    await db.from("approved_sessions").delete().eq("user_id", user.id);
    await db.from("login_passes").delete().eq("user_id", user.id);
    await deleteTestUser(user.id);
  }
});

describe("without a pass", () => {
  let user: TestUser;
  let answer: GoTrueAnswer;

  beforeAll(async () => {
    user = await freshUser();
    answer = await passwordSignIn(user.email);
  });

  it('password sign-in without a pass is refused with 403 "Connexion refusée"', async () => {
    expect(answer.status).toBe(403);
    expect(answer.body.msg ?? answer.body.message).toBe("Connexion refusée");
    expect(answer.body.access_token).toBeUndefined();
    // Only the session `createTestUser` opened (with a pass) exists.
    const { data, error } = await authedClient(user.accessToken).rpc(
      "my_sessions",
    );
    expect(error).toBeNull();
    expect(data?.map(row => row.id)).toEqual([sessionIdOf(user.accessToken)]);
  });

  it("the refusal leaves an out_of_app_login incident with ip and user agent", async () => {
    const incidents = await incidentsOf(user.id);

    expect(incidents).toHaveLength(1);
    expect(incidents[0]).toMatchObject({
      kind: "out_of_app_login",
      email: user.email,
      ip: "203.0.113.10",
      user_agent: "intrus-test",
      auth_method: "password",
      // GoTrue took it from the caller's `X-Forwarded-For`: declared.
      ip_verified: false,
    });
  });

  // Ruling R30: an IP the caller chose is never blocked by the reaction.
  it("the reaction then blocks the account, never the declared IP", async () => {
    await reactTo(user.id);

    const [processed] = await incidentsOf(user.id);
    expect(processed.actions_taken).toEqual([
      "account_blocked",
      "sessions_closed",
    ]);
    const { data: blocks } = await serviceClient()
      .from("blocked_ips")
      .select("ip")
      .eq("ip", "203.0.113.10");
    expect(blocks).toEqual([]);
  });
});

describe("with a pass", () => {
  it("password sign-in with a pass succeeds, consumes the pass and writes a login event", async () => {
    const user = await freshUser();
    await depositLoginPass(user.email);

    const answer = await passwordSignIn(user.email);

    expect(answer.status).toBe(200);
    const sessionId = sessionIdOf(answer.body.access_token ?? "");
    const passes = await passesOf(user.id);
    const pass = passes.at(-1);
    expect(pass?.consumed_at).not.toBeNull();
    expect(pass?.session_id).toBe(sessionId);
    const { data: approved } = await serviceClient()
      .from("approved_sessions")
      .select("*")
      .eq("session_id", sessionId);
    expect(approved).toEqual([
      expect.objectContaining({ user_id: user.id, pass_id: pass?.id }),
    ]);
    const { data: events } = await serviceClient()
      .from("account_events")
      .select("*")
      .eq("session_id", sessionId);
    expect(events).toEqual([
      expect.objectContaining({
        user_id: user.id,
        kind: "login",
        country: "FR",
        // The pass's IP (what Vercel saw), not the session's.
        ip: "127.0.0.1",
      }),
    ]);
    expect(await incidentsOf(user.id)).toHaveLength(0);
  });

  it("a pass is single-use", async () => {
    const user = await freshUser();
    await depositLoginPass(user.email);

    expect((await passwordSignIn(user.email)).status).toBe(200);
    expect((await passwordSignIn(user.email)).status).toBe(403);
    expect((await incidentsOf(user.id)).map(i => i.kind)).toEqual([
      "out_of_app_login",
    ]);
  });

  it("an expired pass does not let a session through", async () => {
    const user = await freshUser();
    await depositLoginPass(user.email);
    const { error } = await serviceClient()
      .from("login_passes")
      .update({ expires_at: new Date(Date.now() - 1000).toISOString() })
      .eq("user_id", user.id)
      .is("consumed_at", null);
    expect(error).toBeNull();

    expect((await passwordSignIn(user.email)).status).toBe(403);
    expect((await incidentsOf(user.id)).map(i => i.kind)).toEqual([
      "out_of_app_login",
    ]);
  });

  it("refreshing an approved session works", async () => {
    const user = await freshUser();
    await depositLoginPass(user.email);
    const answer = await passwordSignIn(user.email);
    expect(answer.status).toBe(200);

    const { data, error } = await anonClient().auth.refreshSession({
      refresh_token: answer.body.refresh_token ?? "",
    });

    expect(error).toBeNull();
    expect(data.session?.access_token).toBeTruthy();
    expect(await incidentsOf(user.id)).toHaveLength(0);
  });

  it("a pass with a foreign country lets the session through and records a foreign_login incident", async () => {
    const user = await freshUser();
    const { data, error } = await anonClient().rpc("issue_login_pass", {
      p_secret: SECRET,
      p_via: "test",
      p_email: user.email,
      p_auth_code: null as unknown as string,
      p_ip: "203.0.113.20",
      p_country: "DE",
      p_city: "Berlin",
      p_user_agent: "vitest",
    });
    expect({ data, error }).toEqual({ data: "ok", error: null });

    const answer = await passwordSignIn(user.email);

    expect(answer.status).toBe(200);
    const incidents = await incidentsOf(user.id);
    expect(incidents).toEqual([
      expect.objectContaining({
        kind: "foreign_login",
        country: "DE",
        city: "Berlin",
        ip: "203.0.113.20",
        // The pass's: what the app's server saw.
        ip_verified: true,
        session_id: sessionIdOf(answer.body.access_token ?? ""),
      }),
    ]);
  });
});

describe("the pass's IP and the session's", () => {
  // Through the app, the session is opened by Boardmate's server (its IP)
  // for a visitor elsewhere (the pass's IP): the two always differ. The same
  // address on both is someone who got a pass through the app, then signed in
  // straight to Supabase with the mailbox's code.
  it("a session from the pass's own IP is refused as out-of-app", async () => {
    const user = await freshUser();
    await depositPassFrom(user.email, "203.0.113.21");

    const answer = await passwordSignIn(user.email, {
      "X-Forwarded-For": "203.0.113.21",
    });

    expect(answer.status).toBe(403);
    expect(answer.body.msg ?? answer.body.message).toBe("Connexion refusée");
    expect(await incidentsOf(user.id)).toEqual([
      expect.objectContaining({ kind: "out_of_app_login", ip: "203.0.113.21" }),
    ]);
  });

  it("a session from another IP than the pass's is accepted", async () => {
    const user = await freshUser();
    await depositPassFrom(user.email, "203.0.113.22");

    const answer = await passwordSignIn(user.email, {
      "X-Forwarded-For": "203.0.113.23",
    });

    expect(answer.status).toBe(200);
  });

  it("without the visitor's IP the session is accepted", async () => {
    const user = await freshUser();
    await depositPassFrom(user.email, null);

    const answer = await passwordSignIn(user.email, {
      "X-Forwarded-For": "203.0.113.24",
    });

    expect(answer.status).toBe(200);
  });

  // A pass from network A (a wrong code in the app), then the right code
  // straight to Supabase from network B: B must not become a server's IP,
  // unblockable, once that session is gone.
  it("a split-network sign-in is not remembered anywhere: B stays blockable", async () => {
    const user = await freshUser();
    await depositPassFrom(user.email, "203.0.113.25");
    const answer = await passwordSignIn(user.email, {
      "X-Forwarded-For": "203.0.113.26",
    });
    expect(answer.status).toBe(200);
    expect(isServerIp("203.0.113.26")).toBe(true);

    localSql(
      `delete from auth.sessions where id = '${sessionIdOf(answer.body.access_token ?? "")}'`,
    );

    expect(isServerIp("203.0.113.26")).toBe(false);
    await block("203.0.113.26");
    // Blocked indeed: the app's server deposits no pass for a visitor there.
    const { data } = await anonClient().rpc("issue_login_pass", {
      p_secret: SECRET,
      p_via: "test",
      p_email: user.email,
      p_auth_code: null as unknown as string,
      p_ip: "203.0.113.26",
      p_country: "FR",
      p_city: null as unknown as string,
      p_user_agent: "vitest",
    });
    expect(data).toBe("blocked_ip");
  });
});

describe("the incident writer", () => {
  it("may insert only the columns the gate writes", () => {
    const can = (column: string) =>
      localSql(
        `select has_column_privilege('bm_incident_writer', 'public.security_incidents', '${column}', 'insert')`,
      );

    expect(
      localSql(
        "select has_table_privilege('bm_incident_writer', 'public.security_incidents', 'insert')",
      ),
    ).toBe("f");
    for (const column of [
      "kind",
      "user_id",
      "email",
      "ip",
      "country",
      "city",
      "user_agent",
      "auth_method",
      "session_id",
    ]) {
      expect(can(column), column).toBe("t");
    }
    for (const column of [
      "id",
      "occurred_at",
      "actions_taken",
      "processed_at",
      "notified_at",
      "handled_at",
      "handled_by",
    ]) {
      expect(can(column), column).toBe("f");
    }
  });

  // On hosted Supabase the hook runs on GoTrue's local connection: the
  // server's address is then the loopback, where dblink's password goes
  // unused (ruling R33). Vault's `incident_writer_host` names the database's
  // own host name. `localSql` connects by socket (no server address at all),
  // as locally as GoTrue does there. Each case runs in one transaction rolled
  // back, so the Vault secret it sets is seen by no other session.
  const writeWithHost = (host: string | null, userId: string) =>
    localSql(
      `begin;
       ${host === null ? "" : `select vault.create_secret('${host}', 'incident_writer_host');`}
       select public.write_incident_autonomously(jsonb_build_object(
         'kind', 'out_of_app_login', 'user_id', '${userId}',
         'auth_method', 'r33-probe'));
       rollback;`,
    );

  it("writes through the host Vault names, from a local connection", async () => {
    const user = await freshUser();
    writeWithHost(dbContainer(), user.id);

    expect((await incidentsOf(user.id)).map(row => row.auth_method)).toEqual([
      "r33-probe",
    ]);
  });

  it.each([
    "::1",
    "127.0.0.1",
    "localhost",
    "0:0:0:0:0:0:0:1",
    "127.0.0.2",
    "::ffff:7f00:1",
    "LocalHost",
    "127.0.0.0/8",
    "0.0.0.0",
    "::",
    "::ffff:0.0.0.0",
  ])("refuses %s as the host, without trying it", async host => {
    const user = await freshUser();

    expect(() => writeWithHost(host, user.id)).toThrow(
      /incident writer host unusable/,
    );
    expect(await incidentsOf(user.id)).toHaveLength(0);
  });

  it("without a Vault host, a local connection has none to use", async () => {
    const user = await freshUser();

    expect(() => writeWithHost(null, user.id)).toThrow(
      /incident writer host unusable/,
    );
  });
});

describe("blocked IP", () => {
  // Ruling R31: the IP of a sign-in without a pass is declared. Taken as a
  // block, it would make the incident alert-only (`blocked_ip_login`): an
  // intruder with the mailbox code would forge a blocked IP to keep the
  // account from being banned.
  it("a direct sign-in declaring a blocked IP is still out_of_app_login, and the account is banned", async () => {
    const user = await freshUser();
    await block(BLOCKED_IP);

    const answer = await passwordSignIn(user.email, {
      "X-Forwarded-For": BLOCKED_IP,
    });

    expect(answer.status).toBe(403);
    expect(answer.body.msg ?? answer.body.message).toBe("Connexion refusée");
    expect(await incidentsOf(user.id)).toEqual([
      expect.objectContaining({
        kind: "out_of_app_login",
        ip: BLOCKED_IP,
        ip_verified: false,
        user_agent: "intrus-test",
      }),
    ]);

    await reactTo(user.id);

    expect((await incidentsOf(user.id))[0].actions_taken).toEqual([
      "account_blocked",
      "sessions_closed",
    ]);
    expect(isBanned(user.id)).toBe(true);
  });

  // With a pass, the visitor is the pass's IP; the session's is the server's.
  it("a blocked client IP with a pass is refused, though the session's IP is the server's", async () => {
    const user = await freshUser();
    await depositPassFrom(user.email, "203.0.113.27");
    // Blocked between the pass and the sign-in (the pass itself is refused
    // to a blocked IP).
    await block("203.0.113.27");

    const answer = await passwordSignIn(user.email, {
      "X-Forwarded-For": "203.0.113.28",
    });

    expect(answer.status).toBe(403);
    expect(await incidentsOf(user.id)).toEqual([
      expect.objectContaining({
        kind: "blocked_ip_login",
        ip: "203.0.113.27",
        ip_verified: true,
      }),
    ]);
    // The refusal rolled the pass's consumption back.
    expect((await passesOf(user.id)).at(-1)?.consumed_at).toBeNull();
  });

  it("the server's own IP blocked by hand still lets sign-ins through the app", async () => {
    const user = await freshUser();
    await block("203.0.113.30");
    await depositPassFrom(user.email, "203.0.113.29");

    const answer = await passwordSignIn(user.email, {
      "X-Forwarded-For": "203.0.113.30",
    });

    expect(answer.status).toBe(200);
    expect(await incidentsOf(user.id)).toEqual([]);
  });
  // A pass without an IP: the app's server could not see the visitor's (no
  // `x-forwarded-for`, as under `next start` locally; Vercel always sends
  // it). Nothing then says the session is opened by the server: its IP is the
  // only one known, and it is checked. At worst a hand-made block on the
  // server's IP refuses the sign-in: closed, never open.
  it("a pass without an IP falls back to the session's IP, blocked here", async () => {
    const user = await freshUser();
    await depositPassFrom(user.email, null);
    await block("203.0.113.31");

    const answer = await passwordSignIn(user.email, {
      "X-Forwarded-For": "203.0.113.31",
    });

    expect(answer.status).toBe(403);
    expect(await incidentsOf(user.id)).toEqual([
      expect.objectContaining({
        kind: "blocked_ip_login",
        ip: "203.0.113.31",
        // No IP on the pass: the session's, declared.
        ip_verified: false,
      }),
    ]);
  });

  it("a pass without an IP still signs in from an unblocked session IP", async () => {
    const user = await freshUser();
    await depositPassFrom(user.email, null);

    const answer = await passwordSignIn(user.email, {
      "X-Forwarded-For": "203.0.113.32",
    });

    expect(answer.status).toBe(200);
    expect(await incidentsOf(user.id)).toEqual([]);
  });
});

describe("sessions opened before the gate", () => {
  it("sessions that existed before the migration are approved", async () => {
    const user = await freshUser();
    await depositLoginPass(user.email);
    const answer = await passwordSignIn(user.email);
    expect(answer.status).toBe(200);
    const sessionId = sessionIdOf(answer.body.access_token ?? "");
    const db = serviceClient();
    await db.from("approved_sessions").delete().eq("session_id", sessionId);

    const { error } = await db.rpc("approve_existing_sessions");
    expect(error).toBeNull();
    const { data: approved } = await db
      .from("approved_sessions")
      .select("pass_id")
      .eq("session_id", sessionId);
    expect(approved).toEqual([{ pass_id: null }]);

    const refreshed = await anonClient().auth.refreshSession({
      refresh_token: answer.body.refresh_token ?? "",
    });
    expect(refreshed.error).toBeNull();
    expect(refreshed.data.session?.access_token).toBeTruthy();
  });
});

describe("e-mail link clicked late", () => {
  function depositLinkPass(code: string, ip: string) {
    return anonClient().rpc("issue_login_pass", {
      p_secret: SECRET,
      p_via: "link",
      p_email: null as unknown as string,
      p_auth_code: code,
      p_ip: ip,
      p_country: "FR",
      p_city: null as unknown as string,
      p_user_agent: "vitest",
    });
  }

  function livePasses(userId: string): string {
    return localSql(
      `select count(*) from public.login_passes
       where user_id = '${userId}' and consumed_at is null and expires_at > now()`,
    );
  }

  // The app revokes the pass of a failed link by its code: the account is
  // found through `auth.flow_state`, which GoTrue must still hold then.
  it.each([
    [
      "a wrong verifier",
      (store: Map<string, string>) => {
        for (const key of store.keys()) {
          if (key.endsWith("-code-verifier")) {
            store.set(key, "x".repeat(56));
          }
        }
      },
    ],
    [
      "an expired code",
      (_store: Map<string, string>, userId?: string) => {
        localSql(
          `update auth.flow_state
           set created_at = now() - interval '9 minutes',
               auth_code_issued_at = now() - interval '9 minutes'
           where user_id = '${userId}'`,
        );
      },
    ],
  ])(
    "after %s, the failed exchange's pass is still revoked by its code",
    async (_, spoil) => {
      const user = await freshUser();
      const { browser, store } = pkceBrowser();
      const code = await clickedLinkCode(user.email, browser);
      const ip = "198.51.100.71";
      const { data: pass } = await depositLinkPass(code, ip);
      expect(pass).toBe("ok");
      spoil(store, user.id);

      const { error } = await browser.auth.exchangeCodeForSession(code);
      expect(error).not.toBeNull();
      expect(livePasses(user.id)).toBe("1");

      const { error: revokeError } = await anonClient().rpc(
        "revoke_login_pass",
        {
          p_secret: SECRET,
          p_email: null as unknown as string,
          p_auth_code: code,
          p_ip: ip,
        },
      );

      expect(revokeError).toBeNull();
      expect(livePasses(user.id)).toBe("0");
    },
  );

  it("a link asked for 15 minutes ago, clicked now, gets its pass and signs in", async () => {
    const user = await freshUser();
    const { url } = localSupabaseEnv();
    const { browser } = pkceBrowser();
    const { error: otpError } = await browser.auth.signInWithOtp({
      email: user.email,
      options: { shouldCreateUser: false },
    });
    expect(otpError).toBeNull();
    const link = await loginLinkTo(user.email);

    // The mail sat unread for 15 minutes: GoTrue's link lives an hour.
    localSql(
      `update auth.flow_state set created_at = now() - interval '15 minutes'
       where user_id = '${user.id}'`,
    );
    const click = await fetch(link, { redirect: "manual" });
    const code = new URL(
      click.headers.get("location") ?? "",
      url,
    ).searchParams.get("code");
    expect(code).toBeTruthy();

    // What the app's /auth/callback does: a pass found by the code, then the
    // exchange.
    const { data: pass, error: passError } = await anonClient().rpc(
      "issue_login_pass",
      {
        p_secret: SECRET,
        p_via: "link",
        p_email: null as unknown as string,
        p_auth_code: code ?? "",
        p_ip: "198.51.100.70",
        p_country: "FR",
        p_city: null as unknown as string,
        p_user_agent: "vitest",
      },
    );
    expect({ pass, passError }).toEqual({ pass: "ok", passError: null });
    const { data, error } = await browser.auth.exchangeCodeForSession(
      code ?? "",
    );

    expect(error).toBeNull();
    expect(data.session?.access_token).toBeTruthy();
    expect(await incidentsOf(user.id)).toHaveLength(0);
  });
});

/** The latest code mailed to `to` since `sinceMs` (sign-in or address change). */
async function codeTo(to: string, sinceMs: number): Promise<string> {
  let code = "";
  await expect
    .poll(
      async () => {
        const search = await fetch(
          `${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`,
        );
        const { messages } = (await search.json()) as {
          messages: {
            ID: string;
            Created: string;
            To: { Address: string }[];
          }[];
        };
        // The search matches substrings: `moved-x@…` is found for `x@…`.
        const latest = messages
          .filter(m => m.To.some(({ Address }) => Address === to))
          .filter(m => Date.parse(m.Created) >= sinceMs)
          .sort((a, b) => b.Created.localeCompare(a.Created))[0];
        if (!latest) {
          return "";
        }
        const mail = (await (
          await fetch(`${MAILPIT}/api/v1/message/${latest.ID}`)
        ).json()) as { Text: string; HTML: string };
        code =
          /(?:>|code:\s*)(\d{6,10})</i.exec(
            `${mail.Text}\n${mail.HTML}`,
          )?.[1] ?? "";

        return code;
      },
      { timeout: 15_000, interval: 250 },
    )
    .not.toBe("");

  return code;
}

/** GoTrue's own verify, as a direct caller would send it. */
async function verify(body: Record<string, string>, jwt?: string) {
  const { url, anonKey } = localSupabaseEnv();
  const res = await fetch(`${url}/auth/v1/verify`, {
    method: "POST",
    headers: {
      apikey: anonKey,
      "Content-Type": "application/json",
      "X-Forwarded-For": "198.51.100.90",
      ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}),
    },
    body: JSON.stringify(body),
  });

  return { status: res.status, body: await res.json() };
}

/** The `auth_method` of the account's only out-of-app incident. */
async function refusedMethod(userId: string): Promise<string | null> {
  const rows = (await incidentsOf(userId)).filter(
    row => row.kind === "out_of_app_login",
  );
  expect(rows).toHaveLength(1);

  return rows[0].auth_method;
}

// What GoTrue tells the hook (`authentication_method`) for each way in. A pass
// is tied to one of them (ruling R32): read here, from refused sign-ins (the
// incident keeps the method), before the gate relies on them.
describe("authentication methods the hook is told", () => {
  it("a password sign-in", async () => {
    const user = await freshUser();
    expect((await passwordSignIn(user.email)).status).toBe(403);

    expect(await refusedMethod(user.id)).toBe("password");
  });

  it("an e-mailed code", async () => {
    const user = await freshUser();
    const since = Date.now();
    const { error } = await anonClient().auth.signInWithOtp({
      email: user.email,
      options: { shouldCreateUser: false },
    });
    expect(error).toBeNull();
    const answer = await verify({
      type: "email",
      email: user.email,
      token: await codeTo(user.email, since),
    });
    expect(answer.status).toBe(403);

    expect(await refusedMethod(user.id)).toBe("otp");
  });

  it("an e-mailed link, exchanged by PKCE", async () => {
    const user = await freshUser();
    const { browser } = pkceBrowser();
    const code = await clickedLinkCode(user.email, browser);
    const { error } = await browser.auth.exchangeCodeForSession(code);
    expect(error).not.toBeNull();

    expect(await refusedMethod(user.id)).toBe("magiclink");
  });

  it("an address change's completing code", async () => {
    const user = await freshUser();
    const newEmail = `moved-${user.email}`;
    const since = Date.now();
    const { url, anonKey } = localSupabaseEnv();
    const asked = await fetch(`${url}/auth/v1/user`, {
      method: "PUT",
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${user.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ email: newEmail }),
    });
    expect(asked.status).toBe(200);
    const first = await verify({
      type: "email_change",
      email: user.email,
      token: await codeTo(user.email, since),
    });
    expect(first.status).toBe(200);
    const second = await verify({
      type: "email_change",
      email: newEmail,
      token: await codeTo(newEmail, since),
    });
    expect(second.status).toBe(403);

    expect(await refusedMethod(user.id)).toBe("otp");
  });

  it("a refresh of a session the gate no longer knows", async () => {
    const user = await freshUser();
    await depositPassFrom(user.email, "198.51.100.91");
    const answer = await passwordSignIn(user.email);
    expect(answer.status).toBe(200);
    localSql(
      `delete from public.approved_sessions
       where session_id = '${sessionIdOf(answer.body.access_token ?? "")}'`,
    );
    const { error } = await anonClient().auth.refreshSession({
      refresh_token: answer.body.refresh_token ?? "",
    });
    expect(error).not.toBeNull();

    expect(await refusedMethod(user.id)).toBe("token_refresh");
  });
});

/** A pass of kind `via` from `ip`, as the app's server deposits it. */
async function passOfKind(
  email: string,
  via: "otp" | "link" | "email_change" | "test",
  ip: string,
) {
  const { data, error } = await anonClient().rpc("issue_login_pass", {
    p_secret: SECRET,
    p_via: via,
    p_email: email,
    p_auth_code: null as unknown as string,
    p_ip: ip,
    p_country: "FR",
    p_city: null as unknown as string,
    p_user_agent: "vitest",
  });
  expect({ data, error }).toEqual({ data: "ok", error: null });
}

/** A code sign-in straight to GoTrue (from 198.51.100.90, as declared). */
async function codeSignIn(email: string) {
  const since = Date.now();
  const { error } = await anonClient().auth.signInWithOtp({
    email,
    options: { shouldCreateUser: false },
  });
  expect(error).toBeNull();

  return verify({ type: "email", email, token: await codeTo(email, since) });
}

/** An address change asked for with the account's session; its first code
 * (the old address's) confirmed. What's left is the new address's code. */
async function addressChangeHalfway(user: TestUser) {
  const newEmail = `moved-${user.email}`;
  const since = Date.now();
  const { url, anonKey } = localSupabaseEnv();
  const asked = await fetch(`${url}/auth/v1/user`, {
    method: "PUT",
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${user.accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email: newEmail }),
  });
  expect(asked.status).toBe(200);
  const first = await verify({
    type: "email_change",
    email: user.email,
    token: await codeTo(user.email, since),
  });
  expect(first.status).toBe(200);

  return {
    complete: async () =>
      verify({
        type: "email_change",
        email: newEmail,
        token: await codeTo(newEmail, since),
      }),
  };
}

function journalKinds(userId: string): string {
  return localSql(
    `select coalesce(string_agg(kind, ',' order by id), '')
     from public.account_events where user_id = '${userId}'`,
  );
}

// A pass approves only the kind of sign-in it was issued for (ruling R32).
// GoTrue tells the hook "otp" for an ordinary code and for an address change's
// completing code alike: the gate knows the latter by the address change
// written in the same transaction.
describe("a pass and the sign-in it was issued for", () => {
  it("an address change's pass does not approve an ordinary code sent straight to Supabase", async () => {
    const user = await freshUser();
    const journal = journalKinds(user.id);
    // The app confirms an address change: its pass is live (from the app's
    // visitor), and the same person signs in with an ordinary code, from
    // another declared IP.
    await passOfKind(user.email, "email_change", "198.51.100.80");
    const answer = await codeSignIn(user.email);

    expect(answer.status).toBe(403);
    expect(await refusedMethod(user.id)).toBe("otp");
    expect(journalKinds(user.id)).toBe(journal);
    expect((await passesOf(user.id)).at(-1)?.consumed_at).toBeNull();
    await reactTo(user.id);
    expect(isBanned(user.id)).toBe(true);
  });

  it("an address change completed with its pass goes through, journaled as the change only", async () => {
    const user = await freshUser();
    const journal = journalKinds(user.id);
    const change = await addressChangeHalfway(user);
    await passOfKind(user.email, "email_change", "198.51.100.81");
    const answer = await change.complete();

    expect(answer.status).toBe(200);
    expect(await incidentsOf(user.id)).toHaveLength(0);
    expect(journalKinds(user.id)).toBe(`${journal},email_changed`);
    expect((await passesOf(user.id)).at(-1)?.consumed_at).not.toBeNull();
  });

  it("a code's pass does not approve an address change's completing code", async () => {
    const user = await freshUser();
    const change = await addressChangeHalfway(user);
    await passOfKind(user.email, "otp", "198.51.100.82");
    const answer = await change.complete();

    expect(answer.status).toBe(403);
    expect(await refusedMethod(user.id)).toBe("otp");
    expect((await passesOf(user.id)).at(-1)?.consumed_at).toBeNull();
  });

  it("a code's pass approves a code sign-in, journaled as a sign-in", async () => {
    const user = await freshUser();
    const journal = journalKinds(user.id);
    await passOfKind(user.email, "otp", "198.51.100.83");
    const answer = await codeSignIn(user.email);

    expect(answer.status).toBe(200);
    expect(await incidentsOf(user.id)).toHaveLength(0);
    expect(journalKinds(user.id)).toBe(`${journal},login`);
  });

  it("a link's pass does not approve a code sign-in", async () => {
    const user = await freshUser();
    await passOfKind(user.email, "link", "198.51.100.84");

    expect((await codeSignIn(user.email)).status).toBe(403);
    expect(await refusedMethod(user.id)).toBe("otp");
  });

  it("a code's pass does not approve a password sign-in", async () => {
    const user = await freshUser();
    await passOfKind(user.email, "otp", "198.51.100.85");

    expect((await passwordSignIn(user.email)).status).toBe(403);
    expect(await refusedMethod(user.id)).toBe("password");
  });

  it("the latest pass of the right kind is the one used", async () => {
    const user = await freshUser();
    await passOfKind(user.email, "otp", "198.51.100.86");
    await passOfKind(user.email, "email_change", "198.51.100.87");
    const answer = await codeSignIn(user.email);

    expect(answer.status).toBe(200);
    const passes = await passesOf(user.id);
    expect(passes.at(-2)?.consumed_at).not.toBeNull();
    expect(passes.at(-1)?.consumed_at).toBeNull();
  });
});
