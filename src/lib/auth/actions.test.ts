import { beforeEach, describe, expect, it, vi } from "vitest";

const loginPass = vi.hoisted(() => ({
  depositLoginPass: vi.fn(),
  reportAppRefusal: vi.fn(),
  revokeLoginPass: vi.fn(),
}));
const verifyOtp = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth/login-pass", () => loginPass);
vi.mock("@/lib/auth/rate-limit", () => ({
  authRateLimitError: vi.fn(async () => null),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { verifyOtp } }),
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
}));

import { verifyCode } from "./actions";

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
