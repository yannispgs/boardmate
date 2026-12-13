import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import { AccountItemNotFoundError, OwnerAccountBlockError } from "@/lib/domain";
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
