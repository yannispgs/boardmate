import type { AuthError } from "@supabase/supabase-js";
import { afterAll, describe, expect, it } from "vitest";

import { addressPauseSeconds, isAddressPause } from "@/lib/auth/otp-error";

import {
  anonClient,
  createTestUser,
  deleteTestUser,
  serviceClient,
} from "./client";
import { localSupabaseEnv } from "./env";

// The app tells the per-address pause between two mails from the global cap by
// the wording GoTrue gives it (`isAddressPause`). Checked here against the
// real local server, which keeps a pause of `max_frequency` (1 s locally).

/**
 * Asks again until GoTrue refuses. The first request opens the pause and the
 * next one, a few milliseconds later, lands inside it; should a slow machine
 * let a whole second go by in between, the request that follows opens a new
 * pause, so the loop still ends — only a server that never refuses fails it.
 */
async function untilRefused(
  request: () => Promise<AuthError | null>,
): Promise<AuthError> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const error = await request();
    if (error) {
      return error;
    }
  }

  throw new Error("GoTrue never refused a request inside its pause");
}

const created: string[] = [];

afterAll(async () => {
  for (const id of created) {
    await deleteTestUser(id);
  }
});

describe("the pause between two mails to one address, on the real server", () => {
  it("is recognised on a login code request", async () => {
    const email = `pause_${Date.now()}_${Math.random().toString(36).slice(2)}@example.com`; // NOSONAR
    const { data, error: createError } =
      await serviceClient().auth.admin.createUser({
        email,
        email_confirm: true,
      });
    expect(createError).toBeNull();
    created.push(data.user?.id ?? "");

    const error = await untilRefused(async () => {
      const { error } = await anonClient().auth.signInWithOtp({
        email,
        options: { shouldCreateUser: false },
      });

      return error;
    });

    expect(error.code).toBe("over_email_send_rate_limit");
    expect(isAddressPause(error)).toBe(true);
    expect(addressPauseSeconds(error)).toBeLessThanOrEqual(1);
  });

  it("is recognised on an address change, which then says it is pending", async () => {
    const user = await createTestUser({ admin: false });
    created.push(user.id);
    const newEmail = `moved_${user.email}`;
    const { url, anonKey } = localSupabaseEnv();
    const asUser = (method: "GET" | "PUT", body?: object) =>
      fetch(`${url}/auth/v1/user`, {
        method,
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${user.accessToken}`,
          "Content-Type": "application/json",
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });

    // The session of an admin-made user has no refresh token for the SDK to
    // hold, so the REST call is made as it is: GoTrue words the refusal
    // `error_code` / `msg`, which the SDK would hand over as `code` / `message`.
    const error = await untilRefused(async () => {
      const answer = await asUser("PUT", { email: newEmail });
      if (answer.ok) {
        return null;
      }
      const body = (await answer.json()) as { error_code: string; msg: string };

      return { code: body.error_code, message: body.msg } as AuthError;
    });

    expect(error.code).toBe("over_email_send_rate_limit");
    expect(isAddressPause(error)).toBe(true);

    // What lets the app reopen the code screen for that same address.
    const pending = (await (await asUser("GET")).json()) as {
      new_email?: string;
    };
    expect(pending.new_email).toBe(newEmail);
  });
});
