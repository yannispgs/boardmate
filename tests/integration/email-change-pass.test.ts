import { afterAll, afterEach, describe, expect, it } from "vitest";

import {
  anonClient,
  createTestUser,
  deleteTestUser,
  passOfKind,
  retireCurrentAddressCode,
  serviceClient,
  type TestUser,
} from "./client";
import { localSql, localSqlAside, moveAddressByHand } from "./db";
import { followLink, requestedChange, verifyChange } from "./gotrue";

// An account's address changes once both of its codes are verified together:
// the database takes the change with the `email_change` pass deposited for it
// (see email-change-actions.test.ts for the app's side).

const users: TestUser[] = [];

async function freshUser(): Promise<TestUser> {
  const user = await createTestUser({ admin: false });
  users.push(user);

  return user;
}

// Marked processed at once, so the `security-incidents` cron job never acts on
// an incident these tests leave.
afterEach(async () => {
  await serviceClient()
    .from("security_incidents")
    .update({ processed_at: new Date().toISOString() })
    .in(
      "user_id",
      users.map(user => user.id),
    )
    .is("processed_at", null);
});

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

async function incidentsOf(userId: string) {
  const { data } = await serviceClient()
    .from("security_incidents")
    .select("kind, email, auth_method")
    .eq("user_id", userId);

  return data;
}

const recordedFor = (user: TestUser) => [
  {
    kind: "out_of_app_login",
    email: user.email,
    auth_method: "email_change",
  },
];

const IP = "198.51.100.95";

/** What a pass names: the new address and the send of codes. */
type Change = { newEmail: string; sentAt: string };
const changePass = (user: TestUser, change: Change) =>
  passOfKind(user.email, "email_change", IP, change);

/** The deposit alone, the current address's code being left as it is. */
const deposit = (user: TestUser, change: Partial<Change>) =>
  anonClient().rpc("issue_login_pass", {
    p_secret: "local-login-pass-secret",
    p_via: "email_change",
    p_email: user.email,
    p_auth_code: null as unknown as string,
    p_ip: IP,
    p_country: "FR",
    p_city: null as unknown as string,
    p_user_agent: "vitest",
    p_new_email: change.newEmail,
    p_change_sent_at: change.sentAt,
  });

const pause = (ms: number) => new Promise(done => setTimeout(done, ms));

describe("without a pass, the address stays", () => {
  it("whichever code came first, by code then by link", async () => {
    const user = await freshUser();
    const change = await requestedChange(user);
    const code = await change.newCode();

    expect((await verifyChange(change.newEmail, code)).status).toBe(200);
    const next = await followLink(change.newEmail, code);

    expect(next.searchParams.get("code")).toBeNull();
    expect(addressOf(user.id)).toBe(both(user.email));
    expect(await incidentsOf(user.id)).toEqual(recordedFor(user));
  });

  it("by code, both of them right", async () => {
    const user = await freshUser();
    const change = await requestedChange(user);
    await verifyChange(user.email, await change.oldCode());
    const answer = await verifyChange(change.newEmail, await change.newCode());

    expect(answer.status).toBe(403);
    expect(answer.body.message).toBe("Connexion refusée");
    expect(addressOf(user.id)).toBe(both(user.email));
    expect(await incidentsOf(user.id)).toEqual(recordedFor(user));
  });

  it("through the admin API, with no incident", async () => {
    const user = await freshUser();
    const { error } = await serviceClient().auth.admin.updateUserById(user.id, {
      email: `moved-${user.email}`,
    });

    expect(error).not.toBeNull();
    expect(addressOf(user.id)).toBe(both(user.email));
    expect(await incidentsOf(user.id)).toEqual([]);
  });

  it("in SQL, with no incident", async () => {
    const user = await freshUser();

    expect(() =>
      localSql(
        `update auth.users set email = 'moved-${user.email}' where id = '${user.id}'`,
      ),
    ).toThrow(/Connexion refusée/);
    expect(addressOf(user.id)).toBe(both(user.email));
    expect(await incidentsOf(user.id)).toEqual([]);
  });

  it("in SQL, the pass of a change made by hand being used up", async () => {
    const user = await freshUser();
    const moved = `moved-${user.email}`;
    moveAddressByHand(user.email, moved);

    expect(() =>
      localSql(
        `update auth.users set email = '${user.email}' where id = '${user.id}'`,
      ),
    ).toThrow(/Connexion refusée/);
    expect(addressOf(user.id)).toBe(both(moved));
  });
});

describe("only the matching pass lets the address change", () => {
  /** The new address's code verified, then `pass`, then the same code again. */
  async function completedAfter(
    pass: (user: TestUser, change: Change) => Promise<unknown>,
  ) {
    const user = await freshUser();
    const change = await requestedChange(user);
    const code = await change.newCode();
    await verifyChange(change.newEmail, code);
    await retireCurrentAddressCode(user.email);
    await pass(user, change);
    const { status } = await verifyChange(change.newEmail, code);
    if (status !== 200) {
      await followLink(change.newEmail, code);
    }

    return { status, address: addressOf(user.id), user, change };
  }

  it("the control: a live one, of that account for that address", async () => {
    const { status, address, change } = await completedAfter(changePass);

    expect(status).toBe(200);
    expect(address).toBe(both(change.newEmail));
  });

  it.each([
    [
      "for another address",
      (user: TestUser, change: Change) =>
        changePass(user, { ...change, newEmail: `other-${user.email}` }),
    ],
    [
      "for another send, a microsecond apart",
      (user: TestUser, change: Change) =>
        changePass(user, {
          ...change,
          sentAt: localSql(
            `select timestamptz '${change.sentAt}' + interval '1 microsecond'`,
          ),
        }),
    ],
    [
      "of another account",
      async (_: TestUser, change: Change) =>
        changePass(await freshUser(), change),
    ],
    [
      "for a sign-in",
      (user: TestUser, change: Change) =>
        passOfKind(user.email, "otp", IP, change),
    ],
    [
      "past its 60 seconds",
      async (user: TestUser, change: Change) => {
        await changePass(user, change);
        localSql(
          `update public.login_passes set expires_at = now()
           where user_id = '${user.id}'`,
        );
      },
    ],
    [
      "dated after the change began",
      async (user: TestUser, change: Change) => {
        await changePass(user, change);
        localSql(
          `update public.login_passes set created_at = now() + interval '30 seconds'
           where user_id = '${user.id}' and via = 'email_change'`,
        );
      },
    ],
  ])("not one %s", async (_name, pass) => {
    const { status, address, user } = await completedAfter(pass);

    expect(status).toBe(403);
    expect(address).toBe(both(user.email));
  });
});

describe("the deposit of an address change's pass", () => {
  const depositedFor = (user: TestUser) =>
    localSql(
      `select count(*) from public.login_passes
       where user_id = '${user.id}' and via = 'email_change'`,
    );

  it.each([
    ["the new address", { newEmail: undefined }],
    ["the new address, empty", { newEmail: "" }],
    ["the new address, blank", { newEmail: "  " }],
    ["the date of the send", { sentAt: undefined }],
  ])("fails without %s", async (_name, missing) => {
    const user = await freshUser();
    const change = await requestedChange(user);
    await retireCurrentAddressCode(user.email);

    expect((await deposit(user, { ...change, ...missing })).error?.code).toBe(
      "22023",
    );
    expect(depositedFor(user)).toBe("0");
  });

  it("fails as long as the current address's code is not retired", async () => {
    const user = await freshUser();
    const change = await requestedChange(user);
    await verifyChange(user.email, await change.oldCode());

    expect((await deposit(user, change)).error?.code).toBe("55000");
    expect(depositedFor(user)).toBe("0");

    await retireCurrentAddressCode(user.email);
    expect((await deposit(user, change)).data).toBe("ok");
    expect(depositedFor(user)).toBe("1");
  });
});

describe("while a pass is alive, only the new address's code completes the change", () => {
  it("not the current address's, by code nor by link", async () => {
    const user = await freshUser();
    const change = await requestedChange(user);
    const code = await change.oldCode();
    await verifyChange(user.email, code);
    await changePass(user, change);

    expect((await verifyChange(user.email, code)).status).toBe(403);
    const next = await followLink(user.email, code);
    expect(next.searchParams.get("code")).toBeNull();
    expect(addressOf(user.id)).toBe(both(user.email));

    const answer = await verifyChange(change.newEmail, await change.newCode());
    expect(answer.status).toBe(200);
    expect(addressOf(user.id)).toBe(both(change.newEmail));
  });

  it.each([0, 20, 40, 80, 160])(
    "not the current address's sent over and over, the pass deposited after %i ms",
    async delay => {
      const user = await freshUser();
      const change = await requestedChange(user);
      const code = await change.oldCode();
      expect((await verifyChange(user.email, code)).status).toBe(200);

      const sent: ReturnType<typeof verifyChange>[] = [];
      const timer = setInterval(
        () => sent.push(verifyChange(user.email, code)),
        5,
      );
      try {
        await pause(delay);
        await changePass(user, change);
        await pause(60);
      } finally {
        clearInterval(timer);
      }
      expect((await Promise.all(sent)).length).toBeGreaterThan(0);
      expect(addressOf(user.id)).toBe(both(user.email));

      const answer = await verifyChange(
        change.newEmail,
        await change.newCode(),
      );
      expect(answer.status).toBe(200);
      expect(addressOf(user.id)).toBe(both(change.newEmail));
    },
    30_000,
  );

  it("not the current address's, sent again meanwhile", async () => {
    const user = await freshUser();
    const change = await requestedChange(user);
    await verifyChange(user.email, await change.oldCode());
    await changePass(user, change);
    // Supabase Auth sends to one account once a second at most.
    await pause(1100);
    const again = await requestedChange(user, change.newEmail);
    const code = await again.oldCode();

    await verifyChange(user.email, code);
    expect((await verifyChange(user.email, code)).status).toBe(403);
    expect(addressOf(user.id)).toBe(both(user.email));
  });
});

describe("a pass belongs to the send of codes it was deposited for", () => {
  it("not to the next one, for the same address", async () => {
    const user = await freshUser();
    const change = await requestedChange(user);
    await verifyChange(user.email, await change.oldCode());
    await changePass(user, change);
    // Supabase Auth sends to one account once a second at most.
    await pause(1100);
    const again = await requestedChange(user, change.newEmail);
    await verifyChange(user.email, await again.oldCode());
    await retireCurrentAddressCode(user.email);
    const code = await again.newCode();

    expect(
      localSql(
        `select count(*) from public.login_passes
         where user_id = '${user.id}' and via = 'email_change'
           and consumed_at is null and expires_at > now() + interval '20 seconds'`,
      ),
    ).toBe("1");
    expect((await verifyChange(change.newEmail, code)).status).toBe(403);
    expect(addressOf(user.id)).toBe(both(user.email));

    // The same code serves with the pass of its own send.
    await changePass(user, again);
    expect((await verifyChange(change.newEmail, code)).status).toBe(200);
    expect(addressOf(user.id)).toBe(both(change.newEmail));
  });

  it("not to the next one, under way when the pass is deposited", async () => {
    const user = await freshUser();
    const change = await requestedChange(user);
    await verifyChange(user.email, await change.oldCode());
    await retireCurrentAddressCode(user.email);
    // Supabase Auth sends to one account once a second at most.
    await pause(1100);

    // The send waits for the account's row until the pass is there.
    const lock = `email-change-${user.id}`;
    const holding = localSqlAside(
      `set application_name = '${lock}';
       begin;
       select 1 from auth.users where id = '${user.id}' for no key update;
       do $$ begin
         for i in 1..200 loop
           exit when exists (
             select 1 from public.login_passes
             where user_id = '${user.id}' and via = 'email_change'
           );
           perform pg_sleep(0.05);
         end loop;
       end $$;
       commit;`,
    );
    const heldBy = (column: string) =>
      localSql(
        `select count(*) from pg_stat_activity h
         where h.application_name = '${lock}' and ${column}`,
      );
    await expect
      .poll(() => heldBy("h.query like '%pg_sleep%'"), { timeout: 5000 })
      .toBe("1");
    const sending = requestedChange(user, change.newEmail);
    await expect
      .poll(
        () =>
          heldBy(
            `exists (select 1 from pg_stat_activity w
             where h.pid = any (pg_blocking_pids(w.pid)))`,
          ),
        { timeout: 5000 },
      )
      .toBe("1");
    expect((await deposit(user, change)).data).toBe("ok");
    await holding;
    const again = await sending;

    await verifyChange(user.email, await again.oldCode());
    await retireCurrentAddressCode(user.email);
    const code = await again.newCode();
    expect((await verifyChange(change.newEmail, code)).status).toBe(403);
    expect(addressOf(user.id)).toBe(both(user.email));

    await changePass(user, again);
    expect((await verifyChange(change.newEmail, code)).status).toBe(200);
    expect(addressOf(user.id)).toBe(both(change.newEmail));
  }, 30_000);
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
