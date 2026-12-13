import { beforeEach, describe, expect, it, vi } from "vitest";

const loginPass = vi.hoisted(() => ({
  depositLoginPass: vi.fn(),
  reportAppRefusal: vi.fn(),
}));
const exchangeCodeForSession = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth/login-pass", () => loginPass);
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { exchangeCodeForSession } }),
}));

import { GET } from "./route";

const CALLBACK = "http://127.0.0.1:3000/auth/callback?code=abc&next=/players";

describe("/auth/callback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    exchangeCodeForSession.mockResolvedValue({ error: null });
  });

  it("deposits the pass for the link's code, then lands on `next`", async () => {
    loginPass.depositLoginPass.mockResolvedValue("ok");

    const res = await GET(new Request(CALLBACK));

    expect(loginPass.depositLoginPass).toHaveBeenCalledWith({
      via: "link",
      authCode: "abc",
    });
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("/players");
  });

  it("sends a blocked IP to « Accès bloqué » without exchanging the code", async () => {
    loginPass.depositLoginPass.mockResolvedValue("blocked_ip");

    const res = await GET(new Request(CALLBACK));

    expect(res.headers.get("location")).toBe("/acces-bloque");
    expect(exchangeCodeForSession).not.toHaveBeenCalled();
  });

  it("falls back to the expired-link page when the pass cannot be deposited", async () => {
    loginPass.depositLoginPass.mockRejectedValue(new Error("rpc down"));

    const res = await GET(new Request(CALLBACK));

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("/login?error=link");
    expect(exchangeCodeForSession).not.toHaveBeenCalled();
  });

  it("reports a refusal by the gate", async () => {
    loginPass.depositLoginPass.mockResolvedValue("ok");
    exchangeCodeForSession.mockResolvedValue({
      error: { status: 403, message: "Connexion refusée" },
    });

    const res = await GET(new Request(CALLBACK));

    expect(loginPass.reportAppRefusal).toHaveBeenCalledWith({
      authCode: "abc",
    });
    expect(res.headers.get("location")).toBe("/login?error=link");
  });
});
