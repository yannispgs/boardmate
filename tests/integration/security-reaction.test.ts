import { afterAll, describe, expect, it } from "vitest";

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
import { localSupabaseEnv } from "./env";

// The deferred reaction to incidents (`process_security_incidents`, run every
// minute by pg_cron) and the yearly purge (`purge_security_history`). The tests
// insert incidents already 2 minutes old — past the 45 s grace the processor
// leaves the app to report its own refusals — and run the processor at once.
// Every IP is a documentation address (RFC 5737).
//
// The real cron job runs the same processor every minute and may take one of
// these incidents first (`skip locked` then makes the test's own call pass it
// by). Either way the same function handles it, so each test waits until its
// incident is processed — by whichever caller — before asserting: the outcome
// is the same, only who did it differs.

const PASSWORD = "test-password-123456";
const NOTIFY_URL = "http://203.0.113.99/api/security/notify";
const NOTIFY_SECRET = "test-notify-secret";
const IPS = {
  outOfApp: "203.0.113.31",
  refusal: "203.0.113.32",
  owner: "203.0.113.33",
  server: "203.0.113.34",
  purge: "203.0.113.35",
  noUser: "203.0.113.36",
  live: "203.0.113.37",
  reban: "203.0.113.38",
  refresh: "203.0.113.39",
  ownerHome: "203.0.113.50",
  ownerServer: "203.0.113.51",
  mcp: "203.0.113.52",
  stale: "203.0.113.53",
  recent: "203.0.113.54",
};

const mcpClients: string[] = [];

const users: TestUser[] = [];

async function freshUser(): Promise<TestUser> {
  const user = await createTestUser({ admin: false });
  users.push(user);

  return user;
}

afterAll(async () => {
  const db = serviceClient();
  if (mcpClients.length > 0) {
    await db.from("mcp_clients").delete().in("id", mcpClients);
  }
  await db.from("blocked_ips").delete().in("ip", Object.values(IPS));
  // The gate remembers the IP of each session it approves with a pass.
  await db.from("server_ips_seen").delete().in("ip", Object.values(IPS));
  for (const user of users) {
    await db.from("security_incidents").delete().eq("user_id", user.id);
    await db.from("account_events").delete().eq("user_id", user.id);
    await db.from("app_refusals").delete().eq("user_id", user.id);
    await db.from("approved_sessions").delete().eq("user_id", user.id);
    await db.from("login_passes").delete().eq("user_id", user.id);
    await deleteTestUser(user.id);
  }
});

const ago = (seconds: number) =>
  new Date(Date.now() - seconds * 1000).toISOString();

async function insertIncident(row: {
  user_id?: string;
  ip: string;
  kind?: string;
  auth_method?: string;
}): Promise<number> {
  const { data, error } = await serviceClient()
    .from("security_incidents")
    .insert({ kind: "out_of_app_login", occurred_at: ago(120), ...row })
    .select("id")
    .single();
  if (error) {
    throw error;
  }

  return data.id;
}

/** Runs the processor, then waits until incident `id` is processed. */
async function processIncidents(id: number): Promise<void> {
  const { error } = await serviceClient().rpc("process_security_incidents");
  expect(error).toBeNull();
  await expect
    .poll(async () => (await incident(id)).processed_at, {
      timeout: 5000,
      interval: 100,
    })
    .not.toBeNull();
}

async function incident(id: number) {
  const { data, error } = await serviceClient()
    .from("security_incidents")
    .select("*")
    .eq("id", id)
    .single();
  if (error) {
    throw error;
  }

  return data;
}

async function blockOf(ip: string) {
  const { data } = await serviceClient()
    .from("blocked_ips")
    .select("reason, incident_id")
    .eq("ip", ip);

  return data;
}

function isBanned(userId: string): boolean {
  return (
    localSql(
      `select coalesce(banned_until > now(), false) from auth.users where id = '${userId}'`,
    ) === "t"
  );
}

function sessionCount(userId: string): number {
  return Number(
    localSql(`select count(*) from auth.sessions where user_id = '${userId}'`),
  );
}

describe("out_of_app_login", () => {
  it("out-of-app incident bans the account, closes its sessions and blocks the IP", async () => {
    const user = await freshUser();
    expect(sessionCount(user.id)).toBe(1);
    const id = await insertIncident({ user_id: user.id, ip: IPS.outOfApp });

    await processIncidents(id);

    const row = await incident(id);
    expect(row.processed_at).not.toBeNull();
    expect(row.kind).toBe("out_of_app_login");
    expect(row.actions_taken).toEqual([
      "account_blocked",
      "sessions_closed",
      "ip_blocked",
    ]);
    expect(isBanned(user.id)).toBe(true);
    expect(sessionCount(user.id)).toBe(0);
    expect(await blockOf(IPS.outOfApp)).toEqual([
      { reason: "auto", incident_id: id },
    ]);
    const { data: events } = await serviceClient()
      .from("account_events")
      .select("kind, detail")
      .eq("user_id", user.id)
      .eq("kind", "account_blocked");
    expect(events).toEqual([
      { kind: "account_blocked", detail: { by: "auto", incident_id: id } },
    ]);

    // GoTrue still reads the account, and refuses it as banned.
    const { url, anonKey } = localSupabaseEnv();
    const res = await fetch(`${url}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: { apikey: anonKey, "Content-Type": "application/json" },
      body: JSON.stringify({ email: user.email, password: PASSWORD }),
    });
    expect(res.status).toBe(400);
    expect((await res.json()).error_code).toBe("user_banned");
  });

  it("a matching app refusal turns it into internal_refusal with no action", async () => {
    const user = await freshUser();
    const { error } = await serviceClient()
      .from("app_refusals")
      .insert({ user_id: user.id, occurred_at: ago(150) });
    expect(error).toBeNull();
    const id = await insertIncident({ user_id: user.id, ip: IPS.refusal });

    await processIncidents(id);

    const row = await incident(id);
    expect(row.kind).toBe("internal_refusal");
    expect(row.actions_taken).toEqual([]);
    expect(row.processed_at).not.toBeNull();
    expect(isBanned(user.id)).toBe(false);
    expect(sessionCount(user.id)).toBe(1);
    expect(await blockOf(IPS.refusal)).toEqual([]);
  });

  it("an app refusal more than 60 s away does not match", async () => {
    const user = await freshUser();
    await serviceClient()
      .from("app_refusals")
      .insert({ user_id: user.id, occurred_at: ago(200) });
    try {
      const id = await insertIncident({ user_id: user.id, ip: IPS.refusal });

      await processIncidents(id);

      expect((await incident(id)).kind).toBe("out_of_app_login");
      expect(isBanned(user.id)).toBe(true);
    } finally {
      await serviceClient().from("blocked_ips").delete().eq("ip", IPS.refusal);
    }
  });

  it("the owner is never banned and keeps sessions; the IP is still blocked", async () => {
    const user = await freshUser();
    const db = serviceClient();
    const { error } = await db.from("app_owner").insert({ user_id: user.id });
    expect(error).toBeNull();
    try {
      const id = await insertIncident({ user_id: user.id, ip: IPS.owner });

      await processIncidents(id);

      const row = await incident(id);
      expect(row.actions_taken).toEqual(["ip_blocked"]);
      expect(isBanned(user.id)).toBe(false);
      expect(sessionCount(user.id)).toBe(1);
      expect(await blockOf(IPS.owner)).toEqual([
        { reason: "auto", incident_id: id },
      ]);
    } finally {
      await db.from("app_owner").delete().eq("user_id", user.id);
    }
  });

  it("an IP seen on a pass-approved session is never blocked", async () => {
    // A session the gate approved, opened from IPS.server: the app's server.
    const server = await freshUser();
    await depositLoginPass(server.email);
    const { url, anonKey } = localSupabaseEnv();
    const res = await fetch(`${url}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: {
        apikey: anonKey,
        "Content-Type": "application/json",
        "X-Forwarded-For": IPS.server,
      },
      body: JSON.stringify({ email: server.email, password: PASSWORD }),
    });
    expect(res.status).toBe(200);

    const user = await freshUser();
    const id = await insertIncident({ user_id: user.id, ip: IPS.server });

    await processIncidents(id);

    const row = await incident(id);
    expect(row.actions_taken).toEqual(["account_blocked", "sessions_closed"]);
    expect(isBanned(user.id)).toBe(true);
    expect(await blockOf(IPS.server)).toEqual([]);
  });
});

describe("alert only", () => {
  it("a refresh of an unapproved session is alert-only: no ban, no sign-out, no IP block", async () => {
    // Only seen around the gate going live (a session opened between
    // `approve_existing_sessions()` and the hook): the app's own server
    // refreshing a friend's session, from Vercel's IP.
    const user = await freshUser();
    const id = await insertIncident({
      user_id: user.id,
      ip: IPS.refresh,
      auth_method: "token_refresh",
    });

    await processIncidents(id);

    const row = await incident(id);
    expect(row.kind).toBe("out_of_app_login");
    expect(row.actions_taken).toEqual([]);
    expect(isBanned(user.id)).toBe(false);
    expect(sessionCount(user.id)).toBe(1);
    expect(await blockOf(IPS.refresh)).toEqual([]);
  });

  it("an IP of the owner's open sessions is never blocked", async () => {
    // The owner signs in through the app from home (the pass's IP); the
    // session itself comes from the server.
    const owner = await freshUser();
    const db = serviceClient();
    const { error } = await db.from("app_owner").insert({ user_id: owner.id });
    expect(error).toBeNull();
    try {
      const { data: pass } = await anonClient().rpc("issue_login_pass", {
        p_secret: "local-login-pass-secret",
        p_via: "test",
        p_email: owner.email,
        p_auth_code: null as unknown as string,
        p_ip: IPS.ownerHome,
        p_country: "FR",
        p_city: null as unknown as string,
        p_user_agent: null as unknown as string,
      });
      expect(pass).toBe("ok");
      const { url, anonKey } = localSupabaseEnv();
      const res = await fetch(`${url}/auth/v1/token?grant_type=password`, {
        method: "POST",
        headers: {
          apikey: anonKey,
          "Content-Type": "application/json",
          "X-Forwarded-For": IPS.ownerServer,
        },
        body: JSON.stringify({ email: owner.email, password: PASSWORD }),
      });
      expect(res.status).toBe(200);

      // Someone else's account, used from the owner's home network.
      const user = await freshUser();
      const id = await insertIncident({ user_id: user.id, ip: IPS.ownerHome });

      await processIncidents(id);

      expect((await incident(id)).actions_taken).toEqual([
        "account_blocked",
        "sessions_closed",
      ]);
      expect(isBanned(user.id)).toBe(true);
      expect(await blockOf(IPS.ownerHome)).toEqual([]);
    } finally {
      await db.from("app_owner").delete().eq("user_id", owner.id);
    }
  });
});

describe("Claude connector", () => {
  it("a banned account loses its Claude connections, journalled once per connection", async () => {
    const user = await freshUser();
    const { family, clientId } = await insertMcpConnection(user.id);
    mcpClients.push(clientId);
    const id = await insertIncident({ user_id: user.id, ip: IPS.mcp });

    await processIncidents(id);

    expect((await incident(id)).actions_taken).toEqual([
      "account_blocked",
      "sessions_closed",
      "mcp_revoked",
      "ip_blocked",
    ]);
    const { data: tokens } = await serviceClient()
      .from("mcp_tokens")
      .select("revoked_at")
      .eq("family", family);
    expect(tokens).toHaveLength(2);
    expect(tokens?.every(t => t.revoked_at !== null)).toBe(true);
    const { data: events } = await serviceClient()
      .from("account_events")
      .select("kind, detail")
      .eq("user_id", user.id)
      .eq("kind", "mcp_revoked");
    expect(events).toEqual([{ kind: "mcp_revoked", detail: { by: "auto" } }]);
  });
});

describe("edge cases", () => {
  it("an incident with no account only blocks the IP", async () => {
    const id = await insertIncident({ ip: IPS.noUser });
    try {
      await processIncidents(id);

      expect((await incident(id)).actions_taken).toEqual(["ip_blocked"]);
      expect(await blockOf(IPS.noUser)).toEqual([
        { reason: "auto", incident_id: id },
      ]);
    } finally {
      await serviceClient().from("blocked_ips").delete().eq("ip", IPS.noUser);
      await serviceClient().from("security_incidents").delete().eq("id", id);
    }
  });

  it("an IP already under a live block is left untouched", async () => {
    const user = await freshUser();
    const { error } = await serviceClient()
      .from("blocked_ips")
      .insert({ ip: IPS.live, reason: "test" });
    expect(error).toBeNull();
    try {
      const id = await insertIncident({ user_id: user.id, ip: IPS.live });

      await processIncidents(id);

      expect((await incident(id)).actions_taken).toEqual([
        "account_blocked",
        "sessions_closed",
      ]);
      expect(await blockOf(IPS.live)).toEqual([
        { reason: "test", incident_id: null },
      ]);
    } finally {
      await serviceClient().from("blocked_ips").delete().eq("ip", IPS.live);
    }
  });

  it("a shorter ban is extended once; a ban for good is not renewed", async () => {
    const user = await freshUser();
    localSql(
      `update auth.users set banned_until = now() + interval '1 day' where id = '${user.id}'`,
    );
    const blockedEvents = async () =>
      (
        await serviceClient()
          .from("account_events")
          .select("id")
          .eq("user_id", user.id)
          .eq("kind", "account_blocked")
      ).data;
    const bannedForGood = () =>
      localSql(
        `select banned_until > now() + interval '99 years' from auth.users where id = '${user.id}'`,
      ) === "t";

    const first = await insertIncident({ user_id: user.id, ip: IPS.reban });
    await processIncidents(first);

    expect((await incident(first)).actions_taken).toEqual([
      "account_blocked",
      "sessions_closed",
      "ip_blocked",
    ]);
    expect(bannedForGood()).toBe(true);
    expect(await blockedEvents()).toHaveLength(1);

    const second = await insertIncident({ user_id: user.id, ip: IPS.reban });
    await processIncidents(second);

    expect((await incident(second)).actions_taken).toEqual([]);
    expect(await blockedEvents()).toHaveLength(1);
  });
});

describe("notification", () => {
  // Run inside one transaction that is rolled back: the incident, the Vault
  // secrets and the pg_net request are never committed. So the cron job cannot
  // take the incident, nobody else ever sees the secrets, and pg_net's worker
  // (which only reads committed rows, then deletes them) cannot drain the
  // queue before the assertion reads it. Answers `notified_at is set` and the
  // queued requests for the incident, as `url auth` lines.
  function notifyRun(
    withSecrets: boolean,
    incident = "'foreign_login', null",
  ): string {
    return localSql(`
      begin;
      ${
        withSecrets
          ? `select from vault.create_secret('${NOTIFY_URL}', 'security_notify_url');
             select from vault.create_secret('${NOTIFY_SECRET}', 'security_notify_secret');`
          : ""
      }
      create temporary table t on commit drop as
        with i as (
          insert into public.security_incidents
            (kind, auth_method, occurred_at, ip)
          values (${incident}, now() - interval '2 minutes', '${IPS.server}')
          returning id
        )
        select id from i;
      select public.process_security_incidents() >= 1;
      select (notified_at is not null)::text from public.security_incidents
        where id = (select id from t);
      select url || ' ' || (headers->>'Authorization')
        from net.http_request_queue
        where convert_from(body, 'utf8')::jsonb->>'incident_id'
          = (select id::text from t);
      rollback;
    `);
  }

  it("without notify secrets no pg_net request is queued", () => {
    // The local stack holds no notify secret (the suite never commits one).
    expect(notifyRun(false)).toBe("t\nfalse");
  });

  it("with notify secrets a request is queued to the URL", () => {
    expect(notifyRun(true)).toBe(
      `t\ntrue\n${NOTIFY_URL} Bearer ${NOTIFY_SECRET}`,
    );
  });

  it("an alert-only refresh incident is notified too", () => {
    expect(notifyRun(true, "'out_of_app_login', 'token_refresh'")).toBe(
      `t\ntrue\n${NOTIFY_URL} Bearer ${NOTIFY_SECRET}`,
    );
  });
});

describe("purge", () => {
  it("purge removes rows older than a year and keeps blocked IPs", async () => {
    const user = await freshUser();
    const db = serviceClient();
    const old = ago(400 * 24 * 3600);
    const recent = ago(10 * 24 * 3600);
    const orphanSession = crypto.randomUUID();

    const insert = async (table: string, rows: object[]) => {
      // biome-ignore lint/suspicious/noExplicitAny: one helper for four tables
      const { error } = await (db.from as any)(table).insert(rows);
      expect(error).toBeNull();
    };
    await insert("account_events", [
      { user_id: user.id, kind: "login", occurred_at: old },
      { user_id: user.id, kind: "login", occurred_at: recent },
    ]);
    await insert("security_incidents", [
      // Already processed: the processor must leave them alone.
      {
        user_id: user.id,
        kind: "foreign_login",
        occurred_at: old,
        processed_at: old,
      },
      {
        user_id: user.id,
        kind: "foreign_login",
        occurred_at: recent,
        processed_at: recent,
      },
    ]);
    await insert("login_passes", [
      { user_id: user.id, via: "test", created_at: old, expires_at: old },
      { user_id: user.id, via: "test", created_at: recent, expires_at: recent },
    ]);
    await insert("app_refusals", [
      { user_id: user.id, occurred_at: old },
      { user_id: user.id, occurred_at: recent },
    ]);
    await insert("approved_sessions", [
      { session_id: orphanSession, user_id: user.id },
    ]);
    const { data: oldIncident } = await db
      .from("security_incidents")
      .select("id")
      .eq("user_id", user.id)
      .eq("occurred_at", old)
      .single();
    await insert("blocked_ips", [
      {
        ip: IPS.purge,
        reason: "test",
        blocked_at: old,
        incident_id: oldIncident?.id,
      },
    ]);

    const { error } = await db.rpc("purge_security_history");
    expect(error).toBeNull();

    for (const [table, column] of [
      ["account_events", "occurred_at"],
      ["security_incidents", "occurred_at"],
      ["login_passes", "created_at"],
      ["app_refusals", "occurred_at"],
    ] as const) {
      const { data } = await db.from(table).select("*").eq("user_id", user.id);
      // Only the recent row is left (plus, for passes and events, those of
      // the sign-in `createTestUser` made just now).
      const dates = (data ?? []).map(r =>
        new Date((r as unknown as Record<string, string>)[column]).getTime(),
      );
      expect(dates, table).toContain(new Date(recent).getTime());
      expect(dates, table).not.toContain(new Date(old).getTime());
    }
    expect(await blockOf(IPS.purge)).toEqual([
      { reason: "test", incident_id: null },
    ]);
    const { data: approved } = await db
      .from("approved_sessions")
      .select("session_id")
      .eq("user_id", user.id);
    // The orphan went; the live session `createTestUser` opened stayed.
    expect(approved?.map(a => a.session_id)).not.toContain(orphanSession);
    expect(approved).toHaveLength(1);
  });

  it("purge lifts blocks that ended more than a year ago, keeps the others", async () => {
    const db = serviceClient();
    const { error: insertError } = await db.from("blocked_ips").insert([
      { ip: IPS.stale, reason: "test", until: ago(400 * 24 * 3600) },
      { ip: IPS.recent, reason: "test", until: ago(10 * 24 * 3600) },
    ]);
    expect(insertError).toBeNull();

    const { error } = await db.rpc("purge_security_history");
    expect(error).toBeNull();

    const { data } = await db
      .from("blocked_ips")
      .select("ip")
      .in("ip", [IPS.stale, IPS.recent]);
    expect(data?.map(r => r.ip)).toEqual([IPS.recent]);
  });

  it("purge forgets a server IP not seen for a year, keeps a recent one", async () => {
    const db = serviceClient();
    const stale = "192.0.2.91";
    const fresh = "192.0.2.92";
    const { error: insertError } = await db.from("server_ips_seen").insert([
      { ip: stale, last_seen_at: ago(400 * 24 * 3600) },
      { ip: fresh, last_seen_at: ago(10 * 24 * 3600) },
    ]);
    expect(insertError).toBeNull();

    try {
      const { error } = await db.rpc("purge_security_history");
      expect(error).toBeNull();

      const { data } = await db
        .from("server_ips_seen")
        .select("ip")
        .in("ip", [stale, fresh]);
      expect(data?.map(r => r.ip)).toEqual([fresh]);
    } finally {
      await db.from("server_ips_seen").delete().in("ip", [stale, fresh]);
    }
  });
});

describe("privileges", () => {
  it.each(["process_security_incidents", "purge_security_history"] as const)(
    "%s is refused to anon and authenticated",
    async fn => {
      const user = await freshUser();
      for (const client of [anonClient(), authedClient(user.accessToken)]) {
        const { error } = await client.rpc(fn);
        expect(error?.code).toBe("42501");
      }
    },
  );

  it("close_user_sessions is internal", async () => {
    const user = await freshUser();
    const { error } = await serviceClient().rpc("close_user_sessions", {
      p_user_id: user.id,
    });
    expect(error).not.toBeNull();
    expect(sessionCount(user.id)).toBe(1);
  });
});

describe("connector refusal", () => {
  it("runs without a request context, as pg_cron does", () => {
    expect(
      localSql(
        // Rolled back: this must not process other suites' incidents for real.
        "begin; select public.process_security_incidents() >= 0; select public.purge_security_history(); rollback;",
      ),
    ).toMatch(/^t/);
  });

  it.each(["process_security_incidents", "purge_security_history"])(
    "%s refuses the connector's claims",
    fn => {
      expect(() =>
        localSql(`
        begin;
        set local request.jwt.claims = '{"mcp": true}';
        select public.${fn}();
        rollback;
      `),
      ).toThrow(/connector/);
    },
  );
});

describe("scheduling", () => {
  it("both jobs are scheduled once, with their schedules", () => {
    expect(
      localSql(
        `select jobname || ' ' || schedule from cron.job
         where jobname like 'security-%' order by jobname`,
      ),
    ).toBe("security-incidents * * * * *\nsecurity-purge 17 3 * * *");
  });
});
