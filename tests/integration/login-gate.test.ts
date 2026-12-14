import { createClient } from "@supabase/supabase-js";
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
import { localSql } from "./db";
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
    .in("ip", [BLOCKED_IP, "203.0.113.10", "203.0.113.20"]);
  // The gate remembers the IP of each session it approves with a pass.
  await db
    .from("server_ips_seen")
    .delete()
    .in("ip", [BLOCKED_IP, "203.0.113.10", "203.0.113.20"]);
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
    });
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
        session_id: sessionIdOf(answer.body.access_token ?? ""),
      }),
    ]);
  });
});

describe("blocked IP", () => {
  it("a blocked IP is refused with a blocked_ip_login incident", async () => {
    const user = await freshUser();
    const { error } = await serviceClient()
      .from("blocked_ips")
      .upsert({ ip: BLOCKED_IP, reason: "test" });
    expect(error).toBeNull();
    await depositLoginPass(user.email);

    const answer = await passwordSignIn(user.email, {
      "X-Forwarded-For": BLOCKED_IP,
    });

    expect(answer.status).toBe(403);
    expect(answer.body.msg ?? answer.body.message).toBe("Connexion refusée");
    expect(await incidentsOf(user.id)).toEqual([
      expect.objectContaining({
        kind: "blocked_ip_login",
        ip: BLOCKED_IP,
        user_agent: "intrus-test",
      }),
    ]);
    // The refusal rolled the pass's consumption back.
    expect((await passesOf(user.id)).at(-1)?.consumed_at).toBeNull();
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

  it("a link asked for 15 minutes ago, clicked now, gets its pass and signs in", async () => {
    const user = await freshUser();
    const { url, anonKey } = localSupabaseEnv();
    // The browser's side of PKCE: it keeps the verifier between the request
    // and the exchange.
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
