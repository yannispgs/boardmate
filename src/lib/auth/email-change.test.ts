import { beforeEach, describe, expect, it, vi } from "vitest";

const updateUser = vi.hoisted(() => vi.fn());
const verifyOtp = vi.hoisted(() => vi.fn());
const depositLoginPass = vi.hoisted(() => vi.fn());
const revokeLoginPass = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth/rate-limit", () => ({
  authRateLimitError: vi.fn(async () => null),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      updateUser,
      getUser: async () => ({ data: { user: { email: "old@example.com" } } }),
      getSession: async () => ({ data: { session: null } }),
    },
  }),
}));
// The codes are verified by a bare client, never the visitor's own.
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ auth: { verifyOtp } }),
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "user-agent": "Mozilla/5.0 Test" }),
}));
vi.mock("@/lib/env", () => ({
  requirePublicEnv: () => ({
    supabaseUrl: "http://127.0.0.1:54321",
    supabaseAnonKey: "anon",
  }),
}));
vi.mock("@/lib/auth/login-pass", () => ({
  depositLoginPass,
  reportAppRefusal: vi.fn(),
  revokeLoginPass,
}));

import {
  confirmEmailCode,
  resendCodes,
  startEmailChange,
} from "./email-change";

const WAIT = "Patiente 5 minutes avant de redemander des codes.";
const FAILED = "Envoi impossible pour le moment. Réessaie dans un instant.";
const PAUSE = {
  code: "over_email_send_rate_limit",
  message: "For security purposes, you can only request this after 59 seconds.",
};

describe("email change: GoTrue send rate limit", () => {
  beforeEach(() => {
    updateUser.mockReset();
    updateUser.mockResolvedValue({ error: PAUSE });
  });

  it("asks to wait 5 minutes when starting", async () => {
    const form = new FormData();
    form.set("email", "new@example.com");

    expect(await startEmailChange({ step: "idle" }, form)).toEqual({
      step: "idle",
      error: WAIT,
    });
  });

  it("asks to wait 5 minutes when resending, keeping the flags", async () => {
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

describe("email change: the global cap on mails", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    updateUser.mockReset();
  });

  // Same code as the per-address pause, another message: a real failure, not
  // « wait 5 minutes », and one that is logged.
  it.each([
    ["the global cap", "email rate limit exceeded"],
    ["a wording it does not know", "Try again later"],
  ])("is a failure, logged, for %s", async (_name, message) => {
    updateUser.mockResolvedValue({
      error: { code: "over_email_send_rate_limit", status: 429, message },
    });
    const form = new FormData();
    form.set("email", "new@example.com");

    expect(await startEmailChange({ step: "idle" }, form)).toEqual({
      step: "idle",
      error: FAILED,
    });
    expect(console.error).toHaveBeenCalledWith(
      "account: email change codes not sent",
      { code: "over_email_send_rate_limit", status: 429, message },
    );
  });
});

describe("email change: the login pass", () => {
  it("answers with an ordinary error, not a crash, when the pass cannot be deposited", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    depositLoginPass.mockRejectedValue(new Error("rpc down"));
    const form = new FormData();
    form.set("which", "new");
    form.set("code", "123456");

    expect(
      await confirmEmailCode(
        { step: "codes", newEmail: "new@example.com", confirmedOld: true },
        form,
      ),
    ).toEqual({
      step: "codes",
      newEmail: "new@example.com",
      confirmedOld: true,
      confirmedNew: false,
      error:
        "Vérification impossible pour le moment. Réessaie dans un instant.",
    });
    expect(verifyOtp).not.toHaveBeenCalled();
  });

  it("kills the pass when the code fails", async () => {
    depositLoginPass.mockResolvedValue("ok");
    verifyOtp.mockResolvedValue({
      data: { session: null },
      error: { status: 403, code: "otp_expired", message: "Token has expired" },
    });
    const form = new FormData();
    form.set("which", "old");
    form.set("code", "123456");

    await confirmEmailCode(
      { step: "codes", newEmail: "new@example.com" },
      form,
    );

    expect(revokeLoginPass).toHaveBeenCalledWith({ email: "old@example.com" });
  });

  // The first code is accepted without a session: nothing will use the pass,
  // which would otherwise stay alive its 60 seconds for anyone with a code.
  it("kills the pass the first code did not use", async () => {
    revokeLoginPass.mockClear();
    depositLoginPass.mockResolvedValue("ok");
    verifyOtp.mockResolvedValue({ data: { session: null }, error: null });
    const form = new FormData();
    form.set("which", "old");
    form.set("code", "123456");

    await confirmEmailCode(
      { step: "codes", newEmail: "new@example.com" },
      form,
    );

    expect(revokeLoginPass).toHaveBeenCalledWith({ email: "old@example.com" });
  });
});
