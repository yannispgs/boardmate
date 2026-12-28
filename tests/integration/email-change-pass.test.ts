import { afterAll, describe, expect, it } from "vitest";

import {
  createTestUser,
  deleteTestUser,
  passOfKind,
  serviceClient,
  type TestUser,
} from "./client";
import { localSql, moveAddressByHand } from "./db";
import { requestedChange, verifyChange } from "./gotrue";

// An account's address changes once both of its codes are verified together:
// the database takes the change with the `email_change` pass deposited for it
// (see email-change-actions.test.ts for the app's side).

const users: TestUser[] = [];

async function freshUser(): Promise<TestUser> {
  const user = await createTestUser({ admin: false });
  users.push(user);

  return user;
}

afterAll(async () => {
  const db = serviceClient();
  const ids = users.map(user => user.id);
  await db.from("security_incidents").delete().in("user_id", ids);
  await db.from("account_events").delete().in("user_id", ids);
  await db.from("approved_sessions").delete().in("user_id", ids);
  await db.from("login_passes").delete().in("user_id", ids);
  for (const id of ids) {
    await deleteTestUser(id);
  }
});

/** The address and the e-mail identity's, as stored. */
function addressOf(userId: string): string {
  return localSql(
    `select u.email || ' ' || (i.identity_data->>'email')
     from auth.users u
     join auth.identities i on i.user_id = u.id and i.provider = 'email'
     where u.id = '${userId}'`,
  );
}

const both = (email: string) => `${email} ${email}`;

/** What is left of a change under way: the account's columns, its codes. */
function pendingOf(userId: string): string {
  return localSql(
    `select concat_ws('|', u.email_change, u.email_change_token_current,
       u.email_change_token_new, u.email_change_confirm_status,
       (select count(*) from auth.one_time_tokens t where t.user_id = u.id))
     from auth.users u where u.id = '${userId}'`,
  );
}

describe("an address changes with its pass", () => {
  it("by code: the pass carries the session it opened", async () => {
    const user = await freshUser();
    const change = await requestedChange(user);
    await verifyChange(user.email, await change.oldCode());
    await passOfKind(user.email, "email_change", "198.51.100.95", {
      ...change,
      newEmail: change.newEmail.toUpperCase(),
    });
    const answer = await verifyChange(change.newEmail, await change.newCode());

    expect(answer.status).toBe(200);
    expect(addressOf(user.id)).toBe(both(change.newEmail));
    const { data: pass } = await serviceClient()
      .from("login_passes")
      .select("consumed_at, session_id")
      .eq("user_id", user.id)
      .eq("via", "email_change")
      .single();
    expect(pass?.consumed_at).not.toBeNull();
    expect(pass?.session_id).not.toBeNull();
    const { data: incidents } = await serviceClient()
      .from("security_incidents")
      .select("kind")
      .eq("user_id", user.id);
    expect(incidents).toEqual([]);
  });

  it("by hand in SQL, a change under way being dropped", async () => {
    const user = await freshUser();
    await requestedChange(user, `asked-${user.email}`);
    const moved = `moved-${user.email}`;
    moveAddressByHand(user.email, moved);

    expect(addressOf(user.id)).toBe(both(moved));
    expect(pendingOf(user.id)).toBe("|||0|0");
  });

  it("by hand, nothing at all when no account has the address", async () => {
    const user = await freshUser();

    expect(() =>
      moveAddressByHand(`typo-${user.email}`, `moved-${user.email}`),
    ).toThrow(`No account has the address typo-${user.email}`);
    expect(addressOf(user.id)).toBe(both(user.email));
  });
});

describe("what does not change the address goes on as before", () => {
  it("confirming an address, other columns, both deletions", async () => {
    const admin = serviceClient().auth.admin;
    const email = `confirm-${crypto.randomUUID()}@example.com`;
    const { data } = await admin.createUser({ email, email_confirm: false });
    const id = data.user?.id ?? "";

    expect(
      (await admin.updateUserById(id, { email_confirm: true })).error,
    ).toBeNull();
    expect((await admin.updateUserById(id, { email })).error).toBeNull();
    // Soft: Supabase Auth scrambles the address and keeps the row.
    expect((await admin.deleteUser(id, true)).error).toBeNull();
    expect(
      localSql(
        `select deleted_at is not null and email <> '${email}'
         from auth.users where id = '${id}'`,
      ),
    ).toBe("t");
    expect((await admin.deleteUser(id)).error).toBeNull();
  });

  it("is closed to every caller of the API", () => {
    expect(
      localSql(
        `select bool_or(has_function_privilege(r, 'public.require_email_change_pass()', 'execute'))
         from unnest(array['anon', 'authenticated', 'service_role']) r`,
      ),
    ).toBe("f");
  });
});
