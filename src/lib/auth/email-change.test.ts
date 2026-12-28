import { beforeEach, describe, expect, it, vi } from "vitest";

const updateUser = vi.hoisted(() => vi.fn());
const verifyOtp = vi.hoisted(() => vi.fn());
const depositLoginPass = vi.hoisted(() => vi.fn());
const revokeLoginPass = vi.hoisted(() => vi.fn());
const NEW = vi.hoisted(() => "new@example.com");

vi.mock("@/lib/auth/rate-limit", () => ({
  authRateLimitError: vi.fn(async () => null),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      updateUser,
      // A change to that new address is already under way.
      getUser: async () => ({
        data: { user: { email: "old@example.com", new_email: NEW } },
      }),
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

const WAIT = "Patiente 59 s avant de redemander des codes.";
const FAILED = "Envoi impossible pour le moment. Réessaie dans un instant.";
const pause = (seconds: number) => ({
  code: "over_email_send_rate_limit",
  message: `For security purposes, you can only request this after ${seconds} seconds.`,
});
const PAUSE = pause(59);

function newAddressForm(): FormData {
  const form = new FormData();
  form.set("email", NEW);

  return form;
}

describe("email change: GoTrue send rate limit", () => {
  beforeEach(() => {
    updateUser.mockReset();
    updateUser.mockResolvedValue({ error: PAUSE });
  });

  // Never the code screen, though the change to this address is under way: both
  // its fields would be open again, with no trace of a code already confirmed.
  it("says how long is left when starting again for the same address", async () => {
    expect(await startEmailChange({ step: "idle" }, newAddressForm())).toEqual({
      step: "idle",
      error: WAIT,
    });
  });

  it("tells the wait in minutes once it is a minute or more", async () => {
    updateUser.mockResolvedValue({ error: pause(241) });

    expect(await startEmailChange({ step: "idle" }, newAddressForm())).toEqual({
      step: "idle",
      error: "Patiente 5 min avant de redemander des codes.",
    });
  });

  it("says how long is left when resending, keeping the flags", async () => {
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
  // « wait a while », and one that is logged.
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

describe("email change: what is logged", () => {
  it("never holds the address a message quotes", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    updateUser.mockReset();
    updateUser.mockResolvedValue({
      error: {
        code: "email_address_invalid",
        status: 400,
        message: 'Email address "new@example.com" is invalid',
      },
    });

    expect(await startEmailChange({ step: "idle" }, newAddressForm())).toEqual({
      step: "idle",
      error: FAILED,
    });
    expect(console.error).toHaveBeenCalledWith(
      "account: email change codes not sent",
      { code: "email_address_invalid", status: 400 },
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
