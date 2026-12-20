import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import {
  AccountItemNotFoundError,
  OwnerAccountBlockError,
  OwnIpBlockError,
  ServerIpBlockError,
} from "@/lib/domain";
import type { Database } from "@/lib/supabase/database.types";
import { createOwnerRepository } from "./owner";

/** A client whose only RPC answers `result`, recording each call. */
function fakeClient(result: { data: unknown; error: unknown }) {
  const calls: Array<{ name: string; args: unknown }> = [];
  const client = {
    rpc: (name: string, args: unknown) => {
      calls.push({ name, args });
      const answer = Promise.resolve(result);
      // `owner_sessions` sets its row type: the builder hands itself back.
      return Object.assign(answer, { overrideTypes: () => answer });
    },
  } as unknown as SupabaseClient<Database>;

  return { client, calls };
}

const session = {
  session_id: "s1",
  user_id: "u1",
  email: "a@example.com",
  created_at: "2026-12-13T08:00:00Z",
  last_active_at: "2026-12-13T09:00:00Z",
  user_agent: "Mozilla/5.0 (iPhone)",
  ip: "203.0.113.5",
  ip_verified: true,
  country: "FR",
  city: "Lyon",
  banned_until: null,
};

describe("owner adapter — accounts", () => {
  it("groups the sessions by account, in the order read", async () => {
    const { client } = fakeClient({
      data: [
        session,
        { ...session, session_id: "s2", ip_verified: false },
        {
          ...session,
          session_id: null,
          user_id: "u2",
          email: "b@example.com",
          created_at: null,
          last_active_at: null,
          banned_until: "2126-12-13T08:00:00Z",
        },
      ],
      error: null,
    });

    const accounts = await createOwnerRepository(client).accounts();

    expect(accounts).toEqual([
      {
        userId: "u1",
        email: "a@example.com",
        bannedUntil: null,
        sessions: [
          {
            id: "s1",
            createdAt: new Date("2026-12-13T08:00:00Z"),
            lastActiveAt: new Date("2026-12-13T09:00:00Z"),
            userAgent: "Mozilla/5.0 (iPhone)",
            ip: "203.0.113.5",
            ipVerified: true,
            country: "FR",
            city: "Lyon",
          },
          expect.objectContaining({ id: "s2", ipVerified: false }),
        ],
      },
      {
        userId: "u2",
        email: "b@example.com",
        bannedUntil: new Date("2126-12-13T08:00:00Z"),
        sessions: [],
      },
    ]);
  });

  it("takes a session with no IP, place nor verification as it is", async () => {
    const { client } = fakeClient({
      data: [
        {
          ...session,
          ip: null,
          ip_verified: null,
          country: null,
          city: null,
          user_agent: null,
          last_active_at: null,
        },
      ],
      error: null,
    });

    const [account] = await createOwnerRepository(client).accounts();

    expect(account.sessions).toEqual([
      expect.objectContaining({
        ip: null,
        ipVerified: false,
        country: null,
        city: null,
        userAgent: null,
        lastActiveAt: new Date(session.created_at),
      }),
    ]);
  });

  it("fails with its own message", async () => {
    const { client } = fakeClient({ data: null, error: { message: "down" } });

    await expect(createOwnerRepository(client).accounts()).rejects.toThrow(
      "Lecture des connexions: down",
    );
  });
});

describe("owner adapter — actions", () => {
  it("signs one session out", async () => {
    const { client, calls } = fakeClient({ data: null, error: null });

    await createOwnerRepository(client).revokeSession("s1");

    expect(calls[0]).toEqual({
      name: "owner_revoke_session",
      args: { p_session_id: "s1" },
    });
  });

  it("blocks until unblocked with 'infinity'", async () => {
    const { client, calls } = fakeClient({ data: null, error: null });

    await createOwnerRepository(client).blockAccount("u1", "forever");

    expect(calls).toEqual([
      {
        name: "owner_block_account",
        args: { p_user_id: "u1", p_until: "infinity" },
      },
    ]);
  });

  it("blocks for an hour with the date an hour ahead", async () => {
    const { client, calls } = fakeClient({ data: null, error: null });
    const before = Date.now();

    await createOwnerRepository(client).blockAccount("u1", "1h");

    const until = Date.parse((calls[0].args as { p_until: string }).p_until);
    expect(until - before).toBeGreaterThanOrEqual(3_600_000);
    expect(until - before).toBeLessThan(3_600_000 + 5_000);
  });

  it("maps BMOWB to OwnerAccountBlockError", async () => {
    const { client } = fakeClient({ data: null, error: { code: "BMOWB" } });

    await expect(
      createOwnerRepository(client).blockAccount("u1", "1h"),
    ).rejects.toBeInstanceOf(OwnerAccountBlockError);
  });

  it("maps BMNOF to AccountItemNotFoundError", async () => {
    const { client } = fakeClient({ data: null, error: { code: "BMNOF" } });

    await expect(
      createOwnerRepository(client).revokeSession("s1"),
    ).rejects.toBeInstanceOf(AccountItemNotFoundError);
  });

  it("signs every session out and says how many", async () => {
    const { client, calls } = fakeClient({ data: 3, error: null });

    expect(await createOwnerRepository(client).revokeAllSessions("u1")).toBe(3);
    expect(calls[0]).toEqual({
      name: "owner_revoke_all_sessions",
      args: { p_user_id: "u1" },
    });
  });

  it("unblocks", async () => {
    const { client, calls } = fakeClient({ data: null, error: null });

    await createOwnerRepository(client).unblockAccount("u1");

    expect(calls[0]).toEqual({
      name: "owner_unblock_account",
      args: { p_user_id: "u1" },
    });
  });
});

const incidentRow = {
  id: 7,
  occurred_at: "2026-12-13T08:00:00Z",
  kind: "out_of_app_login",
  user_id: "u1",
  email: "a@example.com",
  ip: "198.51.100.7",
  country: "DE",
  city: null,
  user_agent: "curl/8.0",
  auth_method: "otp",
  session_id: null,
  actions_taken: ["account_blocked", "sessions_closed"],
  processed_at: "2026-12-13T08:01:00Z",
  notified_at: null,
  handled_at: null,
  handled_by: null,
  ip_verified: false,
};

const incident = {
  id: 7,
  occurredAt: new Date("2026-12-13T08:00:00Z"),
  kind: "out_of_app_login",
  userId: "u1",
  email: "a@example.com",
  ip: "198.51.100.7",
  ipVerified: false,
  country: "DE",
  city: null,
  userAgent: "curl/8.0",
  actionsTaken: ["account_blocked", "sessions_closed"],
  processedAt: new Date("2026-12-13T08:01:00Z"),
  handledAt: null,
};

describe("owner adapter — incidents", () => {
  it("reads the incidents", async () => {
    const { client, calls } = fakeClient({ data: [incidentRow], error: null });

    expect(await createOwnerRepository(client).incidents()).toEqual([incident]);
    expect(calls[0]).toEqual({ name: "owner_incidents", args: {} });
  });

  it("reads one incident with its journal, audit and account", async () => {
    const { client, calls } = fakeClient({
      data: {
        incident: incidentRow,
        events: [
          {
            id: 1,
            occurred_at: "2026-12-13T07:00:00Z",
            kind: "login",
            country: "FR",
            city: "Lyon",
            user_agent: null,
            detail: {},
          },
          // A kind this app does not know yet: skipped.
          {
            id: 2,
            occurred_at: "2026-12-13T07:00:00Z",
            kind: "later_kind",
            country: null,
            city: null,
            user_agent: null,
            detail: {},
          },
        ],
        audit: [
          {
            id: 3,
            occurred_at: "2026-12-13T07:30:00Z",
            table_name: "players",
            record_id: "p1",
            record_label: "Alice",
            action: "insert",
            actor_id: "u1",
            actor_email: "a@example.com",
            actor_roles: [],
            simulated: false,
            channel: "app",
            tx_id: 42,
            old_value: null,
            new_value: { name: "Alice" },
            changed_keys: null,
          },
        ],
        account: {
          email: "a@example.com",
          banned_until: "2126-12-13T08:00:00Z",
        },
        ip_blocked: true,
        ip_blocked_until: "2026-12-14T08:00:00Z",
      },
      error: null,
    });

    const detail = await createOwnerRepository(client).incident(7);

    expect(calls[0]).toEqual({ name: "owner_incident", args: { p_id: 7 } });
    expect(detail.incident).toEqual(incident);
    expect(detail.events).toEqual([
      expect.objectContaining({ id: 1, kind: "login", city: "Lyon" }),
    ]);
    expect(detail.audit).toEqual([
      expect.objectContaining({ id: 3, recordLabel: "Alice", txId: "42" }),
    ]);
    expect(detail.account).toEqual({
      email: "a@example.com",
      bannedUntil: new Date("2126-12-13T08:00:00Z"),
    });
    expect(detail.ipBlocked).toBe(true);
    expect(detail.ipBlockedUntil).toEqual(new Date("2026-12-14T08:00:00Z"));
  });

  it("reads an incident with no account", async () => {
    const { client } = fakeClient({
      data: {
        incident: {
          ...incidentRow,
          user_id: null,
          handled_at: "2026-12-13T09:00:00Z",
        },
        events: [],
        audit: [],
        account: null,
        ip_blocked: false,
        ip_blocked_until: null,
      },
      error: null,
    });

    const detail = await createOwnerRepository(client).incident(7);

    expect(detail.incident.userId).toBeNull();
    expect(detail.incident.handledAt).toEqual(new Date("2026-12-13T09:00:00Z"));
    expect(detail.account).toBeNull();
    expect(detail.ipBlockedUntil).toBeNull();
  });

  it("maps BMNOF on an incident to AccountItemNotFoundError", async () => {
    const { client } = fakeClient({ data: null, error: { code: "BMNOF" } });

    await expect(
      createOwnerRepository(client).incident(7),
    ).rejects.toBeInstanceOf(AccountItemNotFoundError);
  });

  it("marks an incident handled", async () => {
    const { client, calls } = fakeClient({ data: null, error: null });

    await createOwnerRepository(client).markIncidentHandled(7);

    expect(calls[0]).toEqual({
      name: "owner_mark_incident_handled",
      args: { p_id: 7 },
    });
  });

  it("blocks an IP until unblocked, for its incident", async () => {
    const { client, calls } = fakeClient({ data: null, error: null });

    await createOwnerRepository(client).blockIp("198.51.100.7", "forever", 7);

    expect(calls[0]).toEqual({
      name: "owner_block_ip",
      args: { p_ip: "198.51.100.7", p_until: "infinity", p_incident_id: 7 },
    });
  });

  it("blocks an IP for a day", async () => {
    const { client, calls } = fakeClient({ data: null, error: null });
    const before = Date.now();

    await createOwnerRepository(client).blockIp("198.51.100.7", "24h", 7);

    const until = Date.parse((calls[0].args as { p_until: string }).p_until);
    expect(until - before).toBeGreaterThanOrEqual(24 * 3_600_000);
    expect(until - before).toBeLessThan(24 * 3_600_000 + 5_000);
  });

  it("maps BMSRV to ServerIpBlockError", async () => {
    const { client } = fakeClient({ data: null, error: { code: "BMSRV" } });

    await expect(
      createOwnerRepository(client).blockIp("172.18.0.1", "1h", 7),
    ).rejects.toBeInstanceOf(ServerIpBlockError);
  });

  it("maps BMOWI to OwnIpBlockError", async () => {
    const { client } = fakeClient({ data: null, error: { code: "BMOWI" } });

    await expect(
      createOwnerRepository(client).blockIp("203.0.113.9", "1h", 7),
    ).rejects.toBeInstanceOf(OwnIpBlockError);
  });

  it("unblocks an IP", async () => {
    const { client, calls } = fakeClient({ data: null, error: null });

    await createOwnerRepository(client).unblockIp("198.51.100.7");

    expect(calls[0]).toEqual({
      name: "owner_unblock_ip",
      args: { p_ip: "198.51.100.7" },
    });
  });
});

describe("owner adapter — failures and empty columns", () => {
  type Repo = ReturnType<typeof createOwnerRepository>;
  const failures: Array<[string, (r: Repo) => Promise<unknown>, string]> = [
    ["revokeSession", r => r.revokeSession("s1"), "Déconnexion de la session"],
    [
      "revokeAllSessions",
      r => r.revokeAllSessions("u1"),
      "Déconnexion du compte",
    ],
    ["blockAccount", r => r.blockAccount("u1", "1h"), "Blocage du compte"],
    ["unblockAccount", r => r.unblockAccount("u1"), "Déblocage du compte"],
    ["incidents", r => r.incidents(), "Lecture des incidents"],
    ["incident", r => r.incident(7), "Lecture de l'incident"],
    [
      "markIncidentHandled",
      r => r.markIncidentHandled(7),
      "Incident marqué traité",
    ],
    ["blockIp", r => r.blockIp("198.51.100.7", "1h", null), "Blocage de l'IP"],
    ["unblockIp", r => r.unblockIp("198.51.100.7"), "Déblocage de l'IP"],
  ];

  it.each(failures)(
    "%s fails with its own message",
    async (_name, call, what) => {
      const { client } = fakeClient({ data: null, error: { message: "down" } });

      await expect(call(createOwnerRepository(client))).rejects.toThrow(
        `${what}: down`,
      );
    },
  );

  it("reads an incident whose date, processing and ban are empty", async () => {
    const { client } = fakeClient({
      data: {
        incident: { ...incidentRow, occurred_at: null, processed_at: null },
        events: [],
        audit: [],
        account: { email: "a@example.com", banned_until: null },
        ip_blocked: false,
        ip_blocked_until: null,
      },
      error: null,
    });

    const detail = await createOwnerRepository(client).incident(7);

    expect(detail.incident.occurredAt).toEqual(new Date(0));
    expect(detail.incident.processedAt).toBeNull();
    expect(detail.account).toEqual({
      email: "a@example.com",
      bannedUntil: null,
    });
  });
});
