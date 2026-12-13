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
import { localSql } from "./db";

// Administration › Incidents: the owner — and only the owner — lists the
// security incidents, opens one with the journal and the audit of the account
// around it, marks it handled, and blocks or unblocks its IP. A server's IP
// (one a pass-approved session came from) can never be blocked.

const HOUR = 3_600_000;
// TEST-NET-2 addresses: never a real caller of the local stack.
const IP = "198.51.100.21";
const OTHER_IP = "198.51.100.22";
const BLOCKED_IPS = [IP, OTHER_IP];

let owner: TestUser;
let admin: TestUser;
let friend: TestUser;
const users: string[] = [];
const incidents: number[] = [];

/**
 * Inserts an incident already processed (the cron reacts to unprocessed ones
 * older than 45 s: it would ban the account and block the IP).
 */
async function insertIncident(
  row: Partial<{
    kind: string;
    user_id: string | null;
    email: string | null;
    ip: string | null;
    occurred_at: string;
    actions_taken: string[];
  }>,
): Promise<number> {
  const { data, error } = await serviceClient()
    .from("security_incidents")
    .insert({
      kind: "out_of_app_login",
      ip: IP,
      country: "DE",
      user_agent: "curl/8.0",
      actions_taken: ["account_blocked", "ip_blocked"],
      processed_at: new Date().toISOString(),
      ...row,
    })
    .select("id")
    .single();
  if (error) {
    throw error;
  }
  incidents.push(data.id);

  return data.id;
}

function blockedIpRow(ip: string) {
  const row = localSql(
    `select coalesce(extract(epoch from until)::text, 'null') || '|' || reason || '|' || coalesce(incident_id::text, '') || '|' || coalesce(blocked_by::text, '') from public.blocked_ips where ip = '${ip}'`,
  );
  if (!row) {
    return null;
  }
  const [until, reason, incidentId, blockedBy] = row.split("|");

  return {
    until: until === "null" ? null : new Date(Number(until) * 1000),
    reason,
    incidentId: incidentId ? Number(incidentId) : null,
    blockedBy: blockedBy || null,
  };
}

/** One server IP: the stack's gateway, which every test sign-in comes from. */
function serverIp(): string {
  const ip = localSql("select host(s) from public.server_ips() s limit 1");
  if (!ip) {
    throw new Error("no server IP: no pass-approved session is open");
  }

  return ip;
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
  await service.from("blocked_ips").delete().in("ip", BLOCKED_IPS);
  await service.from("security_incidents").delete().in("id", incidents);
  // No foreign key to `auth.users`: the journal outlives the account.
  await service.from("account_events").delete().in("user_id", users);
  localSql(
    `delete from public.audit_log where actor_id in (${users.map(u => `'${u}'`).join(",")})`,
  );
  for (const id of users) {
    await deleteTestUser(id);
  }
});

describe("only the owner", () => {
  type Call = (
    c: ReturnType<typeof authedClient>,
  ) => PromiseLike<{ error: { code: string } | null }>;
  const calls: Array<[string, Call]> = [
    ["owner_incidents", c => c.rpc("owner_incidents", {})],
    ["owner_incident", c => c.rpc("owner_incident", { p_id: 1 })],
    [
      "owner_mark_incident_handled",
      c => c.rpc("owner_mark_incident_handled", { p_id: 1 }),
    ],
    [
      "owner_block_ip",
      c =>
        c.rpc("owner_block_ip", {
          p_ip: IP,
          p_until: new Date(Date.now() + HOUR).toISOString(),
        }),
    ],
    ["owner_unblock_ip", c => c.rpc("owner_unblock_ip", { p_ip: IP })],
  ];

  it.each(calls)(
    "%s refuses an administrator who is not the owner (BMOWN)",
    async (_name, call) => {
      const { error } = await call(authedClient(admin.accessToken));

      expect(error?.code).toBe("BMOWN");
      expect(blockedIpRow(IP)).toBeNull();
    },
  );

  it.each(calls)(
    "%s refuses the connector token, even the owner's (BMMCP)",
    async (_name, call) => {
      const { error } = await call(authedClient(signInternalToken(owner.id)));

      expect(error?.code).toBe("BMMCP");
      expect(blockedIpRow(IP)).toBeNull();
    },
  );

  it.each(calls)(
    "%s is not even executable by an anonymous caller (42501)",
    async (_name, call) => {
      const { error } = await call(anonClient());

      expect(error?.code).toBe("42501");
      expect(blockedIpRow(IP)).toBeNull();
    },
  );
});

describe("owner_incidents", () => {
  it("lists the incidents, newest first", async () => {
    const older = await insertIncident({
      user_id: friend.id,
      email: friend.email,
      occurred_at: new Date(Date.now() - 2 * HOUR).toISOString(),
    });
    const newer = await insertIncident({
      kind: "foreign_login",
      user_id: friend.id,
      email: friend.email,
      actions_taken: [],
    });

    const { data, error } = await authedClient(owner.accessToken).rpc(
      "owner_incidents",
      {},
    );

    expect(error).toBeNull();
    const ids = (data ?? []).map(r => r.id);
    expect(ids.indexOf(newer)).toBeGreaterThanOrEqual(0);
    expect(ids.indexOf(newer)).toBeLessThan(ids.indexOf(older));
    expect(data?.find(r => r.id === older)).toMatchObject({
      kind: "out_of_app_login",
      user_id: friend.id,
      email: friend.email,
      ip: IP,
      handled_at: null,
    });
  });

  it("returns no more than asked", async () => {
    await insertIncident({ user_id: friend.id });
    await insertIncident({ user_id: friend.id });

    const { data } = await authedClient(owner.accessToken).rpc(
      "owner_incidents",
      { p_limit: 1 },
    );

    expect(data).toHaveLength(1);
  });
});

describe("owner_incident", () => {
  it("gives the incident with the account's journal and audit of ±24 h only", async () => {
    // Two days back, so the whole window lies in the past.
    const at = Date.now() - 48 * HOUR;
    const iso = (offset: number) => new Date(at + offset).toISOString();
    const id = await insertIncident({
      user_id: friend.id,
      email: friend.email,
      occurred_at: iso(0),
    });

    const { error: eventsError } = await serviceClient()
      .from("account_events")
      .insert([
        { user_id: friend.id, kind: "login", occurred_at: iso(-23 * HOUR) },
        { user_id: friend.id, kind: "login", occurred_at: iso(23 * HOUR) },
        { user_id: friend.id, kind: "login", occurred_at: iso(-25 * HOUR) },
        { user_id: friend.id, kind: "login", occurred_at: iso(25 * HOUR) },
        // Someone else's, inside the window.
        { user_id: admin.id, kind: "login", occurred_at: iso(HOUR) },
      ]);
    expect(eventsError).toBeNull();

    // The audit trigger writes `audit_log`; here, rows by hand.
    for (const [label, offset, actor] of [
      ["inside-before", -23 * HOUR, friend.id],
      ["inside-after", 23 * HOUR, friend.id],
      ["outside", 25 * HOUR, friend.id],
      ["someone-else", HOUR, admin.id],
    ] as const) {
      localSql(
        `insert into public.audit_log (occurred_at, table_name, record_id, record_label, action, actor_id, channel, tx_id, new_value)
         values ('${iso(offset)}', 'players', '${label}', '${label}', 'insert', '${actor}', 'app', 1, '{}')`,
      );
    }

    const { data, error } = await authedClient(owner.accessToken).rpc(
      "owner_incident",
      { p_id: id },
    );

    expect(error).toBeNull();
    const detail = data as {
      incident: { id: number; ip: string };
      events: Array<{ occurred_at: string; user_id?: string }>;
      audit: Array<{ record_id: string }>;
      account: { email: string; banned_until: string | null } | null;
      ip_blocked: boolean;
    };
    expect(detail.incident).toMatchObject({ id, ip: IP });
    expect(detail.events.map(e => new Date(e.occurred_at).getTime())).toEqual([
      at + 23 * HOUR,
      at - 23 * HOUR,
    ]);
    expect(detail.audit.map(a => a.record_id)).toEqual([
      "inside-after",
      "inside-before",
    ]);
    expect(detail.account).toEqual({
      email: friend.email,
      banned_until: null,
    });
    expect(detail.ip_blocked).toBe(false);
  });

  it("opens an incident with no account", async () => {
    const id = await insertIncident({
      kind: "blocked_ip_login",
      user_id: null,
      email: "inconnu@example.com",
    });

    const { data, error } = await authedClient(owner.accessToken).rpc(
      "owner_incident",
      { p_id: id },
    );

    expect(error).toBeNull();
    expect(data).toMatchObject({
      incident: { id, user_id: null, email: "inconnu@example.com" },
      events: [],
      audit: [],
      account: null,
      ip_blocked: false,
    });
  });

  it("answers BMNOF for an unknown incident", async () => {
    const { error } = await authedClient(owner.accessToken).rpc(
      "owner_incident",
      { p_id: -1 },
    );

    expect(error?.code).toBe("BMNOF");
  });
});

describe("owner_mark_incident_handled", () => {
  it("marks the incident handled, by the owner", async () => {
    const id = await insertIncident({ user_id: friend.id });

    const { error } = await authedClient(owner.accessToken).rpc(
      "owner_mark_incident_handled",
      { p_id: id },
    );

    expect(error).toBeNull();
    const { data } = await serviceClient()
      .from("security_incidents")
      .select("handled_at, handled_by")
      .eq("id", id)
      .single();
    expect(data?.handled_at).not.toBeNull();
    expect(data?.handled_by).toBe(owner.id);
  });

  it("answers BMNOF for an unknown incident", async () => {
    const { error } = await authedClient(owner.accessToken).rpc(
      "owner_mark_incident_handled",
      { p_id: -1 },
    );

    expect(error?.code).toBe("BMNOF");
  });
});

describe("owner_block_ip / owner_unblock_ip", () => {
  const ownerRpc = () => authedClient(owner.accessToken);

  it("refuses a server's IP (BMSRV)", async () => {
    const ip = serverIp();

    const { error } = await ownerRpc().rpc("owner_block_ip", {
      p_ip: ip,
      p_until: "infinity",
    });

    expect(error?.code).toBe("BMSRV");
    expect(blockedIpRow(ip)).toBeNull();
  });

  it("blocks for an hour, then unblocks", async () => {
    const id = await insertIncident({ user_id: friend.id });
    const until = new Date(Date.now() + HOUR);

    const { error } = await ownerRpc().rpc("owner_block_ip", {
      p_ip: IP,
      p_until: until.toISOString(),
      p_incident_id: id,
    });

    expect(error).toBeNull();
    const row = blockedIpRow(IP);
    expect(row).toMatchObject({
      reason: "owner",
      incidentId: id,
      blockedBy: owner.id,
    });
    expect(
      Math.abs((row?.until?.getTime() ?? 0) - until.getTime()),
    ).toBeLessThan(1000);
    const { data: detail } = await ownerRpc().rpc("owner_incident", {
      p_id: id,
    });
    expect(detail).toMatchObject({ ip_blocked: true });

    const { error: unblockError } = await ownerRpc().rpc("owner_unblock_ip", {
      p_ip: IP,
    });

    expect(unblockError).toBeNull();
    expect(blockedIpRow(IP)).toBeNull();
  });

  it("blocks until unblocked, replacing a shorter block", async () => {
    await ownerRpc().rpc("owner_block_ip", {
      p_ip: OTHER_IP,
      p_until: new Date(Date.now() + 24 * HOUR).toISOString(),
    });

    const { error } = await ownerRpc().rpc("owner_block_ip", {
      p_ip: OTHER_IP,
      p_until: "infinity",
    });

    expect(error).toBeNull();
    // Stored as the table's « until unblocked », like the automatic reaction.
    expect(blockedIpRow(OTHER_IP)).toMatchObject({
      until: null,
      reason: "owner",
      incidentId: null,
    });

    await ownerRpc().rpc("owner_unblock_ip", { p_ip: OTHER_IP });
    expect(blockedIpRow(OTHER_IP)).toBeNull();
  });

  it.each([
    ["30 minutes", 0.5 * HOUR],
    ["2 hours", 2 * HOUR],
    ["a past date", -HOUR],
  ])("refuses a duration not offered: %s (22023)", async (_name, span) => {
    const { error } = await ownerRpc().rpc("owner_block_ip", {
      p_ip: IP,
      p_until: new Date(Date.now() + span).toISOString(),
    });

    expect(error?.code).toBe("22023");
    expect(blockedIpRow(IP)).toBeNull();
  });

  it("accepts 24 hours and 7 days (168 hours)", async () => {
    for (const span of [24 * HOUR, 168 * HOUR]) {
      const { error } = await ownerRpc().rpc("owner_block_ip", {
        p_ip: IP,
        p_until: new Date(Date.now() + span).toISOString(),
      });
      expect(error).toBeNull();
    }

    await ownerRpc().rpc("owner_unblock_ip", { p_ip: IP });
    expect(blockedIpRow(IP)).toBeNull();
  });
});
