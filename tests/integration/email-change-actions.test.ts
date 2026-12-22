import { beforeAll, describe, expect, it, vi } from "vitest";

import { createAccountRepository } from "@/lib/supabase/repositories/account";
import { depositLoginPass, serviceClient } from "./client";
import { localSupabaseEnv } from "./env";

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

const MAILPIT = "http://127.0.0.1:54324";

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    data.set(name, value);
  }

  return data;
}

/** The code of the latest mail to `to`, or "" while none has arrived. */
async function latestCode(to: string): Promise<string> {
  const search = await (
    await fetch(`${MAILPIT}/api/v1/search?query=to:${to}`)
  ).json();
  const id = search.messages?.[0]?.ID;
  if (!id) {
    return "";
  }

  const mail = await (await fetch(`${MAILPIT}/api/v1/message/${id}`)).json();

  return />\s*(\d{6,10})\s*</.exec(`${mail.Text}\n${mail.HTML}`)?.[1] ?? "";
}

/**
 * Waits for the code mailed to `to` (both mails use the email_change
 * template), through Vitest's own poller rather than a hand-rolled loop.
 */
async function waitForCode(to: string): Promise<string> {
  let code = "";
  await expect
    .poll(
      async () => {
        code = await latestCode(to);

        return code;
      },
      { timeout: 10_000, interval: 250, message: `No mail for ${to}` },
    )
    .not.toBe("");

  return code;
}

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
    oldEmail,
    newEmail,
    state,
    extra,
    emailNow: async () =>
      (await admin.auth.admin.getUserById(userId)).data.user?.email,
    sessionCount: async () =>
      (await createAccountRepository(await createClient()).sessions()).length,
    journalKinds: async () =>
      (
        await admin
          .from("account_events")
          .select("kind")
          .eq("user_id", userId)
          .order("id")
      ).data?.map(e => e.kind),
    livePasses: async () =>
      (
        await admin
          .from("login_passes")
          .select("id", { count: "exact", head: true })
          .eq("user_id", userId)
          .is("consumed_at", null)
          .gt("expires_at", new Date().toISOString())
      ).count,
    sessionIds: async () =>
      (await createAccountRepository(await createClient()).sessions()).map(
        s => s.id,
      ),
    cleanup: async () => {
      for (const id of [userId, ...extra].filter(Boolean)) {
        await admin.auth.admin.deleteUser(id); // NOSONAR: a few deletions, in order.
      }
    },
  };
}

describe("email change server actions", () => {
  beforeAll(() => {
    const { url, anonKey } = localSupabaseEnv();
    process.env.NEXT_PUBLIC_SUPABASE_URL = url;
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = anonKey;
  });

  it("changes nothing on the old code alone, then finishes on the new one", async () => {
    const c = await startedChange("both");

    try {
      rateLimitCheck.mockClear();
      let state = await c.actions.confirmEmailCode(
        c.state,
        form({ which: "old", code: await waitForCode(c.oldEmail) }),
      );
      endRequest();
      expect(rateLimitCheck).toHaveBeenCalledTimes(1);
      expect(state).toEqual({
        step: "codes",
        newEmail: c.newEmail,
        confirmedOld: true,
        confirmedNew: false,
      });
      expect(await c.emailNow()).toBe(c.oldEmail);

      const original = jarSessionId();
      expect(original).not.toBe("");

      // The second code opens a session: the action deposits its pass itself.
      state = await c.actions.confirmEmailCode(
        state,
        form({ which: "new", code: await waitForCode(c.newEmail) }),
      );
      endRequest();
      expect(state).toEqual({ step: "done", newEmail: c.newEmail });
      expect(await c.emailNow()).toBe(c.newEmail);
      // The browser keeps its session: the one the second code opened is
      // closed, so no request still in flight can find its session revoked.
      expect(jarSessionId()).toBe(original);
      expect(await c.sessionIds()).toEqual([original]);
      // The session opened and closed on the way lived on no device: the
      // journal says the address changed, not « Connexion » then « Appareil
      // déconnecté ».
      expect(await c.journalKinds()).toEqual(["login", "email_changed"]);
      // Nor did the first code leave a pass alive.
      expect(await c.livePasses()).toBe(0);
    } finally {
      await c.cleanup();
    }
  });

  it("changes nothing on the new code alone", async () => {
    const c = await startedChange("newonly");

    try {
      const state = await c.actions.confirmEmailCode(
        c.state,
        form({ which: "new", code: await waitForCode(c.newEmail) }),
      );
      endRequest();

      expect(state).toEqual({
        step: "codes",
        newEmail: c.newEmail,
        confirmedOld: false,
        confirmedNew: true,
      });
      expect(await c.emailNow()).toBe(c.oldEmail);
      expect(await c.sessionCount()).toBe(1);
    } finally {
      await c.cleanup();
    }
  });

  it("refuses a wrong code and keeps the flags", async () => {
    const c = await startedChange("wrong");

    try {
      let state = await c.actions.confirmEmailCode(
        c.state,
        form({ which: "old", code: await waitForCode(c.oldEmail) }),
      );
      endRequest();
      const realNewCode = await waitForCode(c.newEmail);
      const wrongCode = realNewCode === "000000" ? "111111" : "000000";

      state = await c.actions.confirmEmailCode(
        state,
        form({ which: "new", code: wrongCode }),
      );
      expect(state).toEqual({
        step: "codes",
        newEmail: c.newEmail,
        confirmedOld: true,
        confirmedNew: false,
        error: "Code invalide ou expiré. Vérifie l'e-mail reçu.",
      });

      // Not a code at all: refused before asking the auth server.
      state = await c.actions.confirmEmailCode(
        state,
        form({ which: "new", code: "12" }),
      );
      expect(state.error).toBe(
        "Code invalide ou expiré. Vérifie l'e-mail reçu.",
      );
      expect(state.confirmedOld).toBe(true);
      expect(await c.emailNow()).toBe(c.oldEmail);
    } finally {
      await c.cleanup();
    }
  });

  it("stays at the codes and keeps the flags when a resend fails", async () => {
    const c = await startedChange("resend");

    try {
      const state = await c.actions.confirmEmailCode(
        c.state,
        form({ which: "old", code: await waitForCode(c.oldEmail) }),
      );
      endRequest();
      expect(state.confirmedOld).toBe(true);

      // Someone else takes the new address in the meantime.
      const { data } = await c.admin.auth.admin.createUser({
        email: c.newEmail,
        email_confirm: true,
      });
      c.extra.push(data.user?.id ?? "");

      // No new code went out: the confirmation of the old address holds.
      expect(await c.actions.resendCodes(state)).toEqual({
        step: "codes",
        newEmail: c.newEmail,
        confirmedOld: true,
        confirmedNew: false,
        error: "Cette adresse est déjà utilisée.",
      });

      rateLimitCheck.mockResolvedValueOnce("Trop de tentatives." as never);
      expect(await c.actions.resendCodes(state)).toEqual({
        step: "codes",
        newEmail: c.newEmail,
        confirmedOld: true,
        confirmedNew: false,
        error: "Trop de tentatives.",
      });

      // Once the address is free again, a resend issues new codes for both:
      // the earlier confirmation no longer counts. Polled: the auth server
      // refuses a second send to the same user within `max_frequency` (1 s).
      await c.admin.auth.admin.deleteUser(c.extra.pop() ?? "");
      await expect
        .poll(() => c.actions.resendCodes(state), {
          timeout: 10_000,
          interval: 500,
        })
        .toEqual({
          step: "codes",
          newEmail: c.newEmail,
          confirmedOld: false,
          confirmedNew: false,
        });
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

      jar.clear();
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
