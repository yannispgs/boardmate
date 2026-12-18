import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import type { Database } from "@/lib/supabase/database.types";
import { createAccountRepository } from "./account";

/** A client whose only RPC answers `result`, recording what was called. */
function fakeClient(result: { data: unknown; error: unknown }) {
  const calls: string[] = [];
  const client = {
    rpc: async (name: string) => {
      calls.push(name);
      return result;
    },
  } as unknown as SupabaseClient<Database>;

  return { client, calls };
}

const row = {
  id: 1,
  occurred_at: "2026-12-13T10:00:00Z",
  kind: "login",
  country: "FR",
  city: "Lyon",
  user_agent: null,
  detail: {},
};

describe("account adapter — listMyEvents", () => {
  it("skips events of a kind it does not know, null included", async () => {
    const { client } = fakeClient({
      data: [
        row,
        { ...row, id: 2, kind: "something_new" },
        { ...row, id: 3, kind: null },
      ],
      error: null,
    });

    const events = await createAccountRepository(client).listMyEvents();

    expect(events.map(e => e.id)).toEqual([1]);
    expect(events[0]).toMatchObject({
      kind: "login",
      device: "Appareil inconnu",
    });
  });

  it("says « ton journal » when the read fails", async () => {
    const { client } = fakeClient({ data: null, error: { message: "down" } });

    await expect(
      createAccountRepository(client).listMyEvents(),
    ).rejects.toThrow("Lecture de ton journal: down");
  });
});

describe("account adapter — signOutOthers", () => {
  it("closes the other sessions through revoke_my_other_sessions", async () => {
    const { client, calls } = fakeClient({ data: 2, error: null });

    await createAccountRepository(client).signOutOthers();

    expect(calls).toEqual(["revoke_my_other_sessions"]);
  });

  it("throws when the RPC fails", async () => {
    const { client } = fakeClient({ data: null, error: { message: "down" } });

    await expect(
      createAccountRepository(client).signOutOthers(),
    ).rejects.toThrow("down");
  });
});
