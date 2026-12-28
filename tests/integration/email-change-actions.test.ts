import { beforeAll, describe, expect, it, vi } from "vitest";

import type { EmailChangeState } from "@/lib/auth/email-change";
import { createAccountRepository } from "@/lib/supabase/repositories/account";
import { depositLoginPass, serviceClient } from "./client";
import { localSql, moveAddressByHand } from "./db";
import { localSupabaseEnv } from "./env";
import { codeTo, verifyChange } from "./gotrue";

// A cookie store that does NOT mirror writes within a request: the worst case
// for code that reads the session back after `verifyOtp` in the same action.
const jar = new Map<string, string>();
let pending = new Map<string, string>();
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "user-agent": "Mozilla/5.0 Test" }),
  cookies: async () => ({
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string) => pending.set(name, value),
  }),
}));
const rateLimitCheck = vi.hoisted(() => vi.fn(async () => null));
vi.mock("@/lib/auth/rate-limit", () => ({
  authRateLimitError: rateLimitCheck,
}));

function endRequest() {
  for (const [name, value] of pending) {
    if (value) {
      jar.set(name, value);
    } else {
      jar.delete(name);
    }
  }
  pending = new Map();
}

/** `session_id` of the session the cookie jar holds, or "" without one. */
function jarSessionId(): string {
  const raw = [...jar]
    .filter(([name]) => /^sb-.*-auth-token(\.\d+)?$/.test(name))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, value]) => value)
    .join("");
  if (!raw) {
    return "";
  }

  const session = JSON.parse(
    Buffer.from(raw.replace(/^base64-/, ""), "base64url").toString("utf8"),
  );
  const payload = session.access_token.split(".")[1];

  return JSON.parse(Buffer.from(payload, "base64url").toString("utf8"))
    .session_id;
}

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    data.set(name, value);
  }

  return data;
}

/** « Valider », with what is typed in both fields. */
const codes = (oldCode: string, newCode: string) => form({ oldCode, newCode });

/** A well-formed code that is not `code`. */
const wrongFor = (code: string) =>
  code.replace(/^./, first => (first === "9" ? "0" : "9"));

const INVALID_OLD =
  "Code de ton adresse actuelle invalide ou expiré. Vérifie l'e-mail reçu.";
const INVALID_NEW =
  "Code de ta nouvelle adresse invalide ou expiré. Vérifie l'e-mail reçu.";
const STALE =
  "Ces codes ne sont plus valables. Renvoie les codes pour recommencer.";

const PASSWORD = "Passw0rd!xyz";

/**
 * A confirmed account signed in by password, its change to a new address
 * started: both codes are on their way. `cleanup` deletes every account made.
 */
async function startedChange(prefix: string) {
  const { createClient } = await import("@/lib/supabase/server");
  const actions = await import("@/lib/auth/email-change");
  const admin = serviceClient();
  const stamp = `${Date.now()}${Math.random().toString(36).slice(2, 6)}`; // NOSONAR
  const oldEmail = `${prefix}-old${stamp}@example.com`;
  const newEmail = `${prefix}-new${stamp}@example.com`;
  const { data } = await admin.auth.admin.createUser({
    email: oldEmail,
    password: PASSWORD,
    email_confirm: true,
  });
  const userId = data.user?.id ?? "";
  const extra: string[] = [];

  jar.clear();
  await depositLoginPass(oldEmail);
  await (await createClient()).auth.signInWithPassword({
    email: oldEmail,
    password: PASSWORD,
  });
  endRequest();

  const state = await actions.startEmailChange(
    { step: "idle" },
    form({ email: newEmail }),
  );
  endRequest();
  expect(state).toEqual({ step: "codes", newEmail });

  return {
    actions,
    admin,
    userId,
    oldEmail,
    newEmail,
    state,
    extra,
    oldCode: () => codeTo(oldEmail),
    newCode: () => codeTo(newEmail),
    emailNow: async () =>
      (await admin.auth.admin.getUserById(userId)).data.user?.email,
    journalKinds: async () =>
      (
        await admin
          .from("account_events")
          .select("kind")
          .eq("user_id", userId)
          .order("id")
      ).data?.map(e => e.kind),
    /** Every pass deposited for the change, and how many are still alive. */
    passes: async () => {
      const { data } = await admin
        .from("login_passes")
        .select("consumed_at, expires_at")
        .eq("user_id", userId)
        .eq("via", "email_change");

      return {
        deposited: data?.length,
        live: data?.filter(
          p => !p.consumed_at && Date.parse(p.expires_at) > Date.now(),
        ).length,
      };
    },
    /**
     * What the gate recorded, and how much of it is excused: a report by the
     * app within the minute, as the reaction reads it.
     */
    incidents: () => {
      const [recorded, excused] = localSql(
        `select count(*), count(*) filter (where exists (
           select 1 from public.app_refusals r
           where r.user_id = i.user_id
             and abs(extract(epoch from r.occurred_at - i.occurred_at)) <= 60
         ))
         from public.security_incidents i where i.user_id = '${userId}'`,
      ).split("|");

      return { recorded: Number(recorded), excused: Number(excused) };
    },
    sessionIds: async () =>
      (await createAccountRepository(await createClient()).sessions()).map(
        s => s.id,
      ),
    cleanup: async () => {
      // Never left for the `security-incidents` cron job to act on.
      await admin.from("security_incidents").delete().eq("user_id", userId);
      for (const id of [userId, ...extra].filter(Boolean)) {
        await admin.auth.admin.deleteUser(id); // NOSONAR: a few deletions, in order.
      }
    },
  };
}

/**
 * « Renvoyer les codes » until they go out; when that was. Polled: the auth
 * server refuses a second send to the same user within `max_frequency` (1 s).
 */
async function resend(
  c: Awaited<ReturnType<typeof startedChange>>,
  state: EmailChangeState,
): Promise<number> {
  let askedAt = 0;
  await expect
    .poll(
      () => {
        askedAt = Date.now();

        return c.actions.resendCodes(state);
      },
      { timeout: 10_000, interval: 500 },
    )
    .toEqual({ step: "codes", newEmail: c.newEmail });

  return askedAt;
}

describe("email change server actions", () => {
  beforeAll(() => {
    const { url, anonKey } = localSupabaseEnv();
    process.env.NEXT_PUBLIC_SUPABASE_URL = url;
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = anonKey;
  });

  it("moves the address with both codes, in one submission", async () => {
    const c = await startedChange("both");

    try {
      const original = jarSessionId();
      expect(original).not.toBe("");
      rateLimitCheck.mockClear();

      const state = await c.actions.confirmEmailCodes(
        c.state,
        codes(await c.oldCode(), await c.newCode()),
      );
      endRequest();

      expect(state).toEqual({ step: "done", newEmail: c.newEmail });
      expect(rateLimitCheck).toHaveBeenCalledTimes(1);
      expect(await c.emailNow()).toBe(c.newEmail);
      // The browser keeps its session: the one the second code opened is
      // closed, so no request still in flight can find its session revoked.
      expect(jarSessionId()).toBe(original);
      expect(await c.sessionIds()).toEqual([original]);
      // The session opened and closed on the way lived on no device: the
      // journal says the address changed, not « Connexion » then « Appareil
      // déconnecté ».
      expect(await c.journalKinds()).toEqual(["login", "email_changed"]);
      expect(await c.passes()).toEqual({ deposited: 1, live: 0 });
      expect(c.incidents()).toEqual({ recorded: 0, excused: 0 });
    } finally {
      await c.cleanup();
    }
  });

  it("takes the right codes after a mistyped one, nothing being used up", async () => {
    const c = await startedChange("mistyped");

    try {
      const [old, fresh] = [await c.oldCode(), await c.newCode()];
      const short = await c.actions.confirmEmailCodes(
        c.state,
        codes(old, "12"),
      );
      expect(short).toEqual({
        step: "codes",
        newEmail: c.newEmail,
        error: INVALID_NEW,
      });
      const wrong = await c.actions.confirmEmailCodes(
        short,
        codes(wrongFor(old), fresh),
      );
      expect(wrong).toEqual({
        step: "codes",
        newEmail: c.newEmail,
        error: INVALID_OLD,
      });
      expect(await c.passes()).toEqual({ deposited: 0, live: 0 });

      expect(
        (await c.actions.confirmEmailCodes(wrong, codes(old, fresh))).step,
      ).toBe("done");
    } finally {
      await c.cleanup();
    }
  });

  // Each code proves its own address, the current one's first: without it, no
  // pass is ever deposited.
  it.each([
    [
      "the new address's code in both fields",
      (_old: string, fresh: string) => codes(fresh, fresh),
      INVALID_OLD,
    ],
    [
      "the two codes swapped",
      (old: string, fresh: string) => codes(fresh, old),
      INVALID_OLD,
    ],
    [
      "a wrong code for the current address",
      (old: string, fresh: string) => codes(wrongFor(old), fresh),
      INVALID_OLD,
    ],
    [
      "no code for the current address",
      (_old: string, fresh: string) => codes("", fresh),
      INVALID_OLD,
    ],
    [
      "one code under other field names",
      (_old: string, fresh: string) => form({ which: "new", code: fresh }),
      INVALID_OLD,
    ],
    [
      "a new address's code that is not one",
      (old: string) => codes(old, "12"),
      INVALID_NEW,
    ],
  ])(
    "refuses %s, twice, then takes the right ones",
    async (_name, typed, error) => {
      const c = await startedChange("refused");

      try {
        const [old, fresh] = [await c.oldCode(), await c.newCode()];
        const refused = { step: "codes", newEmail: c.newEmail, error };
        const first = await c.actions.confirmEmailCodes(
          c.state,
          typed(old, fresh),
        );
        expect(first).toEqual(refused);
        expect(
          await c.actions.confirmEmailCodes(first, typed(old, fresh)),
        ).toEqual(refused);
        expect(await c.emailNow()).toBe(c.oldEmail);
        expect(await c.passes()).toEqual({ deposited: 0, live: 0 });

        // Nothing was used up: the same codes, rightly typed, still serve.
        expect(
          (await c.actions.confirmEmailCodes(first, codes(old, fresh))).step,
        ).toBe("done");
      } finally {
        await c.cleanup();
      }
    },
  );

  it("asks only for the new address's code once the current one is proven", async () => {
    const c = await startedChange("wrong");

    try {
      const [old, fresh] = [await c.oldCode(), await c.newCode()];
      const wrong = await c.actions.confirmEmailCodes(
        c.state,
        codes(old, wrongFor(fresh)),
      );
      expect(wrong).toEqual({
        step: "codes",
        newEmail: c.newEmail,
        oldProof: expect.any(String),
        error: INVALID_NEW,
      });
      expect(await c.emailNow()).toBe(c.oldEmail);
      expect(await c.passes()).toEqual({ deposited: 1, live: 0 });

      // Its pass gone, no code completes the change outside the form.
      expect((await verifyChange(c.oldEmail, old)).status).toBe(403);
      expect((await verifyChange(c.newEmail, fresh)).status).toBe(403);
      expect(await c.emailNow()).toBe(c.oldEmail);

      expect(
        await c.actions.confirmEmailCodes(wrong, form({ newCode: fresh })),
      ).toEqual({ step: "done", newEmail: c.newEmail });
      expect(await c.emailNow()).toBe(c.newEmail);
    } finally {
      await c.cleanup();
    }
  });

  it("takes a proof only for its account, its addresses and its send", async () => {
    const { signOldAddressProof } = await import(
      "@/lib/auth/email-change-proof"
    );
    const c = await startedChange("proof");

    try {
      const { data } = await c.admin.auth.admin.getUserById(c.userId);
      const change = {
        userId: c.userId,
        oldEmail: c.oldEmail,
        newEmail: c.newEmail,
        sentAt: data.user?.email_change_sent_at ?? "",
      };
      expect(change.sentAt).not.toBe("");
      const newCode = await c.newCode();

      for (const other of [
        { userId: crypto.randomUUID() },
        { oldEmail: `x${c.oldEmail}` },
        { newEmail: `x${c.newEmail}` },
        { sentAt: new Date(Date.parse(change.sentAt) - 1000).toISOString() },
      ]) {
        expect(
          // NOSONAR: one after the other, on the same account.
          await c.actions.confirmEmailCodes(
            {
              ...c.state,
              oldProof: signOldAddressProof({ ...change, ...other }),
            },
            form({ newCode }),
          ),
        ).toEqual({ step: "codes", newEmail: c.newEmail, error: STALE });
      }
      expect(await c.emailNow()).toBe(c.oldEmail);
      expect(await c.passes()).toEqual({ deposited: 0, live: 0 });
    } finally {
      await c.cleanup();
    }
  });

  // Supabase Auth leaves out the trailing zeros of the date it gives.
  it.each(["123456", "120000", "000001", "000000"])(
    "names the send to the microsecond (.%s)",
    async micros => {
      const c = await startedChange("micros");

      try {
        const sentAt = localSql(
          `update auth.users
           set email_change_sent_at = date_trunc('second', email_change_sent_at)
             + interval '${Number(micros)} microseconds'
           where id = '${c.userId}'
           returning to_char(email_change_sent_at, 'HH24:MI:SS.US')`,
        );
        expect(sentAt.endsWith(`.${micros}`)).toBe(true);

        // Read by the server, then taken from the proof.
        const typed = codes(await c.oldCode(), wrongFor(await c.newCode()));
        const once = await c.actions.confirmEmailCodes(c.state, typed);
        expect(once.error).toBe(INVALID_NEW);
        expect(
          (
            await c.actions.confirmEmailCodes(
              once,
              form({ newCode: await c.newCode() }),
            )
          ).step,
        ).toBe("done");
        expect(
          localSql(
            `select string_agg(to_char(change_sent_at, 'HH24:MI:SS.US'), ' ')
             from public.login_passes
             where user_id = '${c.userId}' and via = 'email_change'`,
          ),
        ).toBe(`${sentAt} ${sentAt}`);
      } finally {
        await c.cleanup();
      }
    },
  );

  it("moves the address once when the form is sent twice at the same time", async () => {
    const c = await startedChange("twice");

    try {
      const typed = codes(await c.oldCode(), await c.newCode());
      const answers = await Promise.all([
        c.actions.confirmEmailCodes(c.state, typed),
        c.actions.confirmEmailCodes(c.state, typed),
      ]);

      // Whichever went first, the change is made and told, no pass is left
      // behind and no refusal goes unexplained.
      expect(answers.map(({ step }) => step)).toContain("done");
      expect(await c.emailNow()).toBe(c.newEmail);
      expect((await c.passes()).live).toBe(0);
      const { recorded, excused } = c.incidents();
      expect(excused).toBe(recorded);
    } finally {
      await c.cleanup();
    }
  });

  it("starts over with new codes when one was already used outside the form", async () => {
    const c = await startedChange("half");

    try {
      const [old, fresh] = [await c.oldCode(), await c.newCode()];
      expect((await verifyChange(c.newEmail, fresh)).status).toBe(200);

      const state = await c.actions.confirmEmailCodes(
        c.state,
        codes(old, fresh),
      );
      expect(state).toEqual({
        step: "codes",
        newEmail: c.newEmail,
        error: STALE,
      });
      expect(await c.emailNow()).toBe(c.oldEmail);
      expect(await c.passes()).toEqual({ deposited: 0, live: 0 });
      // The app asked for it, and says so.
      expect(c.incidents()).toEqual({ recorded: 1, excused: 1 });

      const resentAt = await resend(c, state);
      expect(
        await c.actions.confirmEmailCodes(
          { step: "codes", newEmail: c.newEmail },
          codes(
            await codeTo(c.oldEmail, resentAt),
            await codeTo(c.newEmail, resentAt),
          ),
        ),
      ).toEqual({ step: "done", newEmail: c.newEmail });
      expect(await c.emailNow()).toBe(c.newEmail);
    } finally {
      await c.cleanup();
    }
  });

  // The pass names the send whose codes the form checks, whatever goes out
  // while it does.
  it("leaves the next send to its own codes, out while the form is checked", async () => {
    const c = await startedChange("between");
    const send = globalThis.fetch;
    const answers: number[] = [];
    let resentAt = 0;

    try {
      const typed = codes(await c.oldCode(), await c.newCode());
      vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
        const { url } = new Request(input, init);
        if (url.endsWith("/rpc/retire_current_address_code") && !resentAt) {
          resentAt = await resend(c, c.state);
        }
        const answer = await send(input, init);
        if (url.endsWith("/rpc/issue_login_pass")) {
          // The pass is there: the next send's own code, straight away.
          const next = await codeTo(c.newEmail, resentAt);
          for (let i = 0; i < 2; i += 1) {
            answers.push((await verifyChange(c.newEmail, next)).status);
          }
        }

        return answer;
      });

      const state = await c.actions.confirmEmailCodes(c.state, typed);

      expect(answers).toEqual([200, 403]);
      expect(await c.emailNow()).toBe(c.oldEmail);
      expect(state.error).toBe(INVALID_NEW);
      expect(await c.passes()).toEqual({ deposited: 1, live: 0 });

      // The proof was of the earlier send: new codes are asked for.
      vi.restoreAllMocks();
      expect(
        await c.actions.confirmEmailCodes(
          state,
          form({ newCode: await codeTo(c.newEmail, resentAt) }),
        ),
      ).toEqual({ step: "codes", newEmail: c.newEmail, error: STALE });
      expect(await c.emailNow()).toBe(c.oldEmail);
    } finally {
      vi.restoreAllMocks();
      await c.cleanup();
    }
  }, 30_000);

  // The report names the account by its address, which another tab may change
  // between the refusal and the report.
  it("excuses its refusal wherever the address went in the meantime", async () => {
    const c = await startedChange("moved");
    const send = globalThis.fetch;
    let moves = 0;

    try {
      const [old, fresh] = [await c.oldCode(), await c.newCode()];
      expect((await verifyChange(c.newEmail, fresh)).status).toBe(200);
      vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
        const { url } = new Request(input, init);
        if (url.endsWith("/rpc/report_app_refusal") && moves === 0) {
          moves += 1;
          moveAddressByHand(c.oldEmail, c.newEmail);
        }

        return send(input, init);
      });

      await c.actions.confirmEmailCodes(c.state, codes(old, fresh));

      expect(moves).toBe(1);
      expect(await c.emailNow()).toBe(c.newEmail);
      expect(c.incidents()).toEqual({ recorded: 1, excused: 1 });
    } finally {
      vi.restoreAllMocks();
      await c.cleanup();
    }
  });

  it("keeps the proof when a resend fails, drops it once new codes went out", async () => {
    const c = await startedChange("resend");

    try {
      const [old, fresh] = [await c.oldCode(), await c.newCode()];
      const state = await c.actions.confirmEmailCodes(
        c.state,
        codes(old, wrongFor(fresh)),
      );
      expect(state.oldProof).toBeTruthy();

      // Someone else takes the new address in the meantime.
      const { data } = await c.admin.auth.admin.createUser({
        email: c.newEmail,
        email_confirm: true,
      });
      c.extra.push(data.user?.id ?? "");
      expect(await c.actions.resendCodes(state)).toEqual({
        ...state,
        error: "Cette adresse est déjà utilisée.",
      });

      rateLimitCheck.mockResolvedValueOnce("Trop de tentatives." as never);
      expect(await c.actions.resendCodes(state)).toEqual({
        ...state,
        error: "Trop de tentatives.",
      });

      // Once the address is free again, a resend issues new codes for both:
      // the earlier proof no longer counts, even sent again.
      await c.admin.auth.admin.deleteUser(c.extra.pop() ?? "");
      const resentAt = await resend(c, state);
      expect(
        await c.actions.confirmEmailCodes(
          state,
          form({ newCode: await codeTo(c.newEmail, resentAt) }),
        ),
      ).toEqual({ step: "codes", newEmail: c.newEmail, error: STALE });
      expect(await c.emailNow()).toBe(c.oldEmail);
    } finally {
      await c.cleanup();
    }
  });

  it("refuses an invalid address, the current one, and a signed-out caller", async () => {
    const c = await startedChange("start");

    try {
      expect(
        await c.actions.startEmailChange(
          { step: "idle" },
          form({ email: "nope" }),
        ),
      ).toEqual({ step: "idle", error: "Adresse e-mail invalide." });
      expect(
        await c.actions.startEmailChange(
          { step: "idle" },
          form({ email: c.oldEmail.toUpperCase() }),
        ),
      ).toEqual({ step: "idle", error: "C'est déjà ton adresse." });

      const typed = codes(await c.oldCode(), await c.newCode());
      jar.clear();
      expect(await c.actions.confirmEmailCodes(c.state, typed)).toEqual({
        step: "codes",
        newEmail: c.newEmail,
        error: STALE,
      });
      expect(await c.emailNow()).toBe(c.oldEmail);
      expect(
        await c.actions.startEmailChange(
          { step: "idle" },
          form({ email: `x${c.newEmail}` }),
        ),
      ).toEqual({
        step: "idle",
        error: "Envoi impossible pour le moment. Réessaie dans un instant.",
      });
    } finally {
      await c.cleanup();
    }
  });
});
