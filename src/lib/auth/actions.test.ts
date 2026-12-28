import { beforeEach, describe, expect, it, vi } from "vitest";

const loginPass = vi.hoisted(() => ({
  depositLoginPass: vi.fn(),
  reportAppRefusal: vi.fn(),
  revokeLoginPass: vi.fn(),
}));
const verifyOtp = vi.hoisted(() => vi.fn());
const signInWithOtp = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth/login-pass", () => loginPass);
vi.mock("@/lib/auth/rate-limit", () => ({
  authRateLimitError: vi.fn(async () => null),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { verifyOtp, signInWithOtp } }),
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
}));

import { signInWithEmail, verifyCode } from "./actions";

function codeForm(): FormData {
  const form = new FormData();
  form.set("email", "ami@example.com");
  form.set("token", "123456");

  return form;
}

describe("verifyCode and the login pass", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("answers with an ordinary error, not a crash, when the pass cannot be deposited", async () => {
    loginPass.depositLoginPass.mockRejectedValue(new Error("rpc down"));

    expect(await verifyCode({}, codeForm())).toEqual({
      error: "Connexion impossible pour le moment. Réessaie dans un instant.",
    });
    expect(verifyOtp).not.toHaveBeenCalled();
  });

  it("sends a blocked IP to « Accès bloqué » without trying the code", async () => {
    loginPass.depositLoginPass.mockResolvedValue("blocked_ip");

    await expect(verifyCode({}, codeForm())).rejects.toThrow(
      "redirect:/acces-bloque",
    );
    expect(verifyOtp).not.toHaveBeenCalled();
  });

  it("reports a refusal by the gate and keeps the usual message", async () => {
    loginPass.depositLoginPass.mockResolvedValue("ok");
    verifyOtp.mockResolvedValue({
      error: { status: 403, message: "Connexion refusée" },
    });

    expect(await verifyCode({}, codeForm())).toEqual({
      error: "Code invalide ou expiré. Redemande un code.",
    });
    expect(loginPass.reportAppRefusal).toHaveBeenCalledWith({
      email: "ami@example.com",
    });
  });

  it("does not report a wrong code", async () => {
    loginPass.depositLoginPass.mockResolvedValue("ok");
    verifyOtp.mockResolvedValue({
      error: { status: 403, code: "otp_expired", message: "Token has expired" },
    });

    await verifyCode({}, codeForm());
    expect(loginPass.reportAppRefusal).not.toHaveBeenCalled();
  });

  it("kills the pass when the code fails, so it cannot serve elsewhere", async () => {
    loginPass.depositLoginPass.mockResolvedValue("ok");
    verifyOtp.mockResolvedValue({
      error: { status: 403, code: "otp_expired", message: "Token has expired" },
    });

    await verifyCode({}, codeForm());
    expect(loginPass.revokeLoginPass).toHaveBeenCalledWith({
      email: "ami@example.com",
    });
  });

  it("keeps the pass when the code works (the gate consumed it)", async () => {
    loginPass.depositLoginPass.mockResolvedValue("ok");
    verifyOtp.mockResolvedValue({ error: null });

    await expect(verifyCode({}, codeForm())).rejects.toThrow("redirect:/");
    expect(loginPass.revokeLoginPass).not.toHaveBeenCalled();
  });
});

function emailForm(email = "ami@example.com"): FormData {
  const form = new FormData();
  form.set("email", email);

  return form;
}

const SENT = { sent: true, email: "ami@example.com" };
const FAILED = {
  error: "Envoi impossible pour le moment. Réessaie dans un instant.",
  email: "ami@example.com",
};

describe("signInWithEmail", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("refuses what is not an address, without asking Supabase", async () => {
    expect(await signInWithEmail({}, emailForm("nope"))).toEqual({
      error: "Renseigne une adresse e-mail valide.",
    });
    expect(signInWithOtp).not.toHaveBeenCalled();
  });

  // A known address just mailed, a known one in its pause and an unknown one
  // must look the same from the browser: same shape, same text.
  it("answers alike for a sent code, the per-address pause and an unknown address", async () => {
    const answers = [];

    for (const error of [
      null,
      {
        status: 429,
        code: "over_email_send_rate_limit",
        message:
          "For security purposes, you can only request this after 59 seconds.",
      },
      {
        status: 422,
        code: "otp_disabled",
        message: "Signups not allowed for otp",
      },
    ]) {
      signInWithOtp.mockResolvedValue({ error });
      answers.push(JSON.stringify(await signInWithEmail({}, emailForm())));
    }

    expect(answers).toEqual(Array(3).fill(JSON.stringify(SENT)));
    expect(console.error).not.toHaveBeenCalled();
  });

  it("keeps the global cap on mails a failure, and logs it", async () => {
    const error = {
      status: 429,
      code: "over_email_send_rate_limit",
      message: "email rate limit exceeded",
    };
    signInWithOtp.mockResolvedValue({ error });

    expect(await signInWithEmail({}, emailForm())).toEqual(FAILED);
    expect(console.error).toHaveBeenCalledWith(
      "signInWithEmail: code request failed",
      error,
    );
  });

  it("never logs the address a GoTrue message quotes", async () => {
    signInWithOtp.mockResolvedValue({
      error: {
        status: 400,
        code: "email_address_invalid",
        message: 'Email address "ami@example.com" is invalid',
      },
    });

    expect(await signInWithEmail({}, emailForm())).toEqual(FAILED);
    expect(console.error).toHaveBeenCalledWith(
      "signInWithEmail: code request failed",
      { code: "email_address_invalid", status: 400 },
    );
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(
      "ami@example.com",
    );
  });

  it("treats a message it does not know as a failure", async () => {
    signInWithOtp.mockResolvedValue({
      error: {
        status: 429,
        code: "over_email_send_rate_limit",
        message: "Please slow down",
      },
    });

    expect(await signInWithEmail({}, emailForm())).toEqual(FAILED);
  });

  it("keeps a breakdown a failure", async () => {
    signInWithOtp.mockResolvedValue({
      error: {
        status: 500,
        code: "unexpected_failure",
        message: "Error sending magic link email",
      },
    });

    expect(await signInWithEmail({}, emailForm())).toEqual(FAILED);
  });
});
