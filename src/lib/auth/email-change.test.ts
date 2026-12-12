import { beforeEach, describe, expect, it, vi } from "vitest";

const updateUser = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth/rate-limit", () => ({
  authRateLimitError: vi.fn(async () => null),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      updateUser,
      getUser: async () => ({ data: { user: { email: "old@example.com" } } }),
    },
  }),
}));
vi.mock("@/lib/supabase/repositories/account", () => ({
  createAccountRepository: vi.fn(),
}));

import { resendCodes, startEmailChange } from "./email-change";

const WAIT = "Patiente une minute avant de redemander des codes.";

describe("email change: GoTrue send rate limit", () => {
  beforeEach(() => {
    updateUser.mockReset();
    updateUser.mockResolvedValue({
      error: { code: "over_email_send_rate_limit" },
    });
  });

  it("asks to wait a minute when starting", async () => {
    const form = new FormData();
    form.set("email", "new@example.com");

    expect(await startEmailChange({ step: "idle" }, form)).toEqual({
      step: "idle",
      error: WAIT,
    });
  });

  it("asks to wait a minute when resending, keeping the flags", async () => {
    expect(
      await resendCodes({
        step: "codes",
        newEmail: "new@example.com",
        confirmedOld: true,
      }),
    ).toEqual({
      step: "codes",
      newEmail: "new@example.com",
      confirmedOld: true,
      confirmedNew: false,
      error: WAIT,
    });
  });
});
