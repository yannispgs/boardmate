import { beforeAll, describe, expect, it, vi } from "vitest";

import { createAccountRepository } from "@/lib/supabase/repositories/account";
import { serviceClient } from "./client";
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

const MAILPIT = "http://127.0.0.1:54324";

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    data.set(name, value);
  }

  return data;
}

async function waitForMail(to: string, pattern: RegExp): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const search = await (
      await fetch(`${MAILPIT}/api/v1/search?query=to:${to}`)
    ).json();
    const id = search.messages?.[0]?.ID;
    if (id) {
      const mail = await (
        await fetch(`${MAILPIT}/api/v1/message/${id}`)
      ).json();
      const match = pattern.exec(`${mail.Text}\n${mail.HTML}`);
      if (match) {
        return match[1];
      }
    }
    await new Promise(resolve => setTimeout(resolve, 250));
  }

  throw new Error(`No mail for ${to}`);
}

describe("email change server actions", () => {
  beforeAll(() => {
    const { url, anonKey } = localSupabaseEnv();
    process.env.NEXT_PUBLIC_SUPABASE_URL = url;
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = anonKey;
  });

  it("proves the old address, then the new one, leaving one session", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    const actions = await import("@/lib/auth/email-change");
    const admin = serviceClient();
    const stamp = Date.now();
    const oldEmail = `old${stamp}@example.com`;
    const newEmail = `new${stamp}@example.com`;
    const { data } = await admin.auth.admin.createUser({
      email: oldEmail,
      password: "Passw0rd!xyz",
      email_confirm: true,
    });
    const userId = data.user?.id ?? "";
    const sessionCount = async () =>
      (await createAccountRepository(await createClient()).sessions()).length;

    try {
      // A password login: no fresh e-mail-code proof yet.
      await (await createClient()).auth.signInWithPassword({
        email: oldEmail,
        password: "Passw0rd!xyz",
      });
      endRequest();

      let state = await actions.startEmailChange(
        { step: "idle" },
        form({ email: newEmail }),
      );
      endRequest();
      expect(state.step).toBe("old");

      const oldCode = await waitForMail(
        oldEmail,
        /enter the code:\s*(\d{6,10})/i,
      );
      rateLimitCheck.mockClear();
      state = await actions.confirmOldEmail(state, form({ code: oldCode }));
      endRequest();
      // One attempt, one count: the inner step does not count it again.
      expect(rateLimitCheck).toHaveBeenCalledTimes(1);
      expect(state).toEqual({ step: "new", newEmail });
      // The password session was replaced by the code session and revoked.
      expect(await sessionCount()).toBe(1);

      const newCode = await waitForMail(newEmail, />(\d{6,10})</);
      state = await actions.confirmNewEmail(state, form({ code: newCode }));
      endRequest();
      expect(state).toEqual({ step: "done", newEmail });
      expect(await sessionCount()).toBe(1);
      expect(
        (await admin.auth.admin.getUserById(userId)).data.user?.email,
      ).toBe(newEmail);
    } finally {
      if (userId) {
        await admin.auth.admin.deleteUser(userId);
      }
    }
  });

  it("refuses the new address without a fresh e-mail-code login", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    const actions = await import("@/lib/auth/email-change");
    const admin = serviceClient();
    const stamp = Date.now();
    const oldEmail = `pw${stamp}@example.com`;
    const { data } = await admin.auth.admin.createUser({
      email: oldEmail,
      password: "Passw0rd!xyz",
      email_confirm: true,
    });
    jar.clear();

    try {
      await (await createClient()).auth.signInWithPassword({
        email: oldEmail,
        password: "Passw0rd!xyz",
      });
      endRequest();

      const state = await actions.resendNewCode({
        step: "new",
        newEmail: `x${stamp}@example.com`,
      });

      expect(state).toEqual({
        step: "idle",
        error: "Confirme d'abord ton adresse actuelle.",
      });
    } finally {
      if (data.user?.id) {
        await admin.auth.admin.deleteUser(data.user.id);
      }
    }
  });
});
