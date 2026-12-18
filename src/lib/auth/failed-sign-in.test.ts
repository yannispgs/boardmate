import { beforeEach, describe, expect, it, vi } from "vitest";

const loginPass = vi.hoisted(() => ({
  reportAppRefusal: vi.fn(),
  revokeLoginPass: vi.fn(),
}));
vi.mock("@/lib/auth/login-pass", () => loginPass);

import { settleFailedSignIn } from "./failed-sign-in";

const GATE_REFUSAL = { status: 403, message: "Connexion refusée" };
const WRONG_CODE = { status: 403, code: "otp_expired", message: "expired" };

describe("settleFailedSignIn", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("kills the pass of a failed code, and stops there for a wrong code", async () => {
    await settleFailedSignIn({ email: "a@b.c" }, WRONG_CODE);

    expect(loginPass.revokeLoginPass).toHaveBeenCalledWith({ email: "a@b.c" });
    expect(loginPass.reportAppRefusal).not.toHaveBeenCalled();
  });

  it("reports a refusal by the gate, after the revocation", async () => {
    const order: string[] = [];
    loginPass.revokeLoginPass.mockImplementation(async () => {
      order.push("revoke");
    });
    loginPass.reportAppRefusal.mockImplementation(async () => {
      order.push("report");
    });

    await settleFailedSignIn({ authCode: "abc" }, GATE_REFUSAL);

    expect(loginPass.revokeLoginPass).toHaveBeenCalledWith({ authCode: "abc" });
    expect(loginPass.reportAppRefusal).toHaveBeenCalledWith({
      authCode: "abc",
    });
    expect(order).toEqual(["revoke", "report"]);
  });

  it("does nothing for a sign-in that names no account", async () => {
    await settleFailedSignIn({ email: "" }, GATE_REFUSAL);

    expect(loginPass.revokeLoginPass).not.toHaveBeenCalled();
    expect(loginPass.reportAppRefusal).not.toHaveBeenCalled();
  });
});
