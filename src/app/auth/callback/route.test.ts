import { beforeEach, describe, expect, it, vi } from "vitest";

const loginPass = vi.hoisted(() => ({
  depositLoginPass: vi.fn(),
  reportAppRefusal: vi.fn(),
  revokeLoginPass: vi.fn(),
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

  it("kills the pass when the exchange fails", async () => {
    loginPass.depositLoginPass.mockResolvedValue("ok");
    exchangeCodeForSession.mockResolvedValue({
      error: { status: 400, message: "invalid flow state" },
    });

    const res = await GET(new Request(CALLBACK));

    expect(loginPass.revokeLoginPass).toHaveBeenCalledWith({ authCode: "abc" });
    expect(res.headers.get("location")).toBe("/login?error=link");
  });

  it("without a code, the database knows no account: no exchange, nothing to undo", async () => {
    loginPass.depositLoginPass.mockResolvedValue("unknown");

    const res = await GET(
      new Request("http://127.0.0.1:3000/auth/callback?next=/players"),
    );

    expect(loginPass.depositLoginPass).toHaveBeenCalledWith({
      via: "link",
      authCode: "",
    });
    // The exchange would clear the PKCE verifier cookie of a link still
    // pending in this browser.
    expect(exchangeCodeForSession).not.toHaveBeenCalled();
    expect(loginPass.revokeLoginPass).not.toHaveBeenCalled();
    expect(res.headers.get("location")).toBe("/login?error=link");
  });

  it("a code no account owns is not exchanged either", async () => {
    loginPass.depositLoginPass.mockResolvedValue("unknown");

    const res = await GET(new Request(CALLBACK));

    expect(exchangeCodeForSession).not.toHaveBeenCalled();
    expect(res.headers.get("location")).toBe("/login?error=link");
  });
});
