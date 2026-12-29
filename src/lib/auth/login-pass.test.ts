import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => vi.fn());

vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ rpc }) }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "203.0.113.5" }),
}));

import { depositLoginPass, retireCurrentAddressCode } from "./login-pass";

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
  process.env.LOGIN_PASS_SECRET = "secret";
});

describe("depositLoginPass: the RPC's answer", () => {
  beforeEach(() => {
    rpc.mockReset();
  });

  it.each(["ok", "blocked_ip", "unknown"])("passes on %s", async answer => {
    rpc.mockResolvedValue({ data: answer, error: null });

    expect(await depositLoginPass({ via: "otp", email: "a@b.c" })).toBe(answer);
  });

  it.each([null, "OK", true, ["ok"]])(
    "treats an unexpected answer (%j) as an error",
    async answer => {
      rpc.mockResolvedValue({ data: answer, error: null });

      await expect(
        depositLoginPass({ via: "otp", email: "a@b.c" }),
      ).rejects.toThrow(/unexpected answer/);
    },
  );

  it("throws on an RPC error", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "secret" } });

    await expect(
      depositLoginPass({ via: "otp", email: "a@b.c" }),
    ).rejects.toThrow(/issue_login_pass failed: secret/);
  });
});

describe("depositLoginPass: an e-mail link", () => {
  it("sends the link's code, and no address", async () => {
    rpc.mockReset();
    rpc.mockResolvedValue({ data: "ok", error: null });

    await depositLoginPass({ via: "link", authCode: "code" });

    expect(rpc.mock.calls[0][1]).toMatchObject({
      p_email: null,
      p_auth_code: "code",
    });
  });
});

describe("depositLoginPass: an address change", () => {
  beforeEach(() => {
    rpc.mockReset();
    rpc.mockResolvedValue({ data: "ok", error: null });
  });

  it("names the only address and the only send the pass serves for", async () => {
    await depositLoginPass({
      via: "email_change",
      email: "a@b.c",
      change: { newEmail: "d@e.f", sentAt: "2026-12-28T10:00:00.123456Z" },
    });

    expect(rpc.mock.calls[0][1]).toMatchObject({
      p_via: "email_change",
      p_email: "a@b.c",
      p_new_email: "d@e.f",
      // As read, to the microsecond.
      p_change_sent_at: "2026-12-28T10:00:00.123456Z",
    });
  });

  it("is the only sign-in that names them", async () => {
    await depositLoginPass({ via: "otp", email: "a@b.c" });

    expect(rpc.mock.calls[0][1]).not.toHaveProperty("p_new_email");
    expect(rpc.mock.calls[0][1]).not.toHaveProperty("p_change_sent_at");
  });
});

describe("retireCurrentAddressCode", () => {
  beforeEach(() => {
    rpc.mockReset();
  });

  it("names the account by its current address", async () => {
    rpc.mockResolvedValue({ data: null, error: null });

    await retireCurrentAddressCode("a@b.c");

    expect(rpc).toHaveBeenCalledExactlyOnceWith("retire_current_address_code", {
      p_secret: "secret",
      p_email: "a@b.c",
    });
  });

  it("throws on an RPC error", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "down" } });

    await expect(retireCurrentAddressCode("a@b.c")).rejects.toThrow(
      /retire_current_address_code failed: down/,
    );
  });
});

describe("reportAppRefusal", () => {
  beforeEach(() => {
    rpc.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it("logs an RPC error and never throws", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "down" } });
    const { reportAppRefusal } = await import("./login-pass");

    await expect(
      reportAppRefusal({ authCode: "code" }),
    ).resolves.toBeUndefined();
    expect(rpc.mock.calls[0][1]).toMatchObject({
      p_email: null,
      p_auth_code: "code",
    });
    expect(console.error).toHaveBeenCalledWith(
      "login gate: report_app_refusal failed",
      { message: "down" },
    );
  });
});

describe("isIpBlocked: the cache", () => {
  // A fresh module each time: the cache lives in the module.
  async function fresh() {
    vi.resetModules();
    return (await import("./login-pass")).isIpBlocked;
  }

  beforeEach(() => {
    rpc.mockReset();
    rpc.mockResolvedValue({ data: false, error: null });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-14T08:00:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("fails open on an RPC error, logged and not remembered", async () => {
    const isIpBlocked = await fresh();
    vi.spyOn(console, "error").mockImplementation(() => {});
    rpc.mockResolvedValue({ data: null, error: { message: "down" } });

    expect(await isIpBlocked("198.51.100.1")).toBe(false);
    expect(await isIpBlocked("198.51.100.1")).toBe(false);
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(console.error).toHaveBeenCalledWith(
      "login gate: is_ip_blocked_for_server failed",
      { message: "down" },
    );
  });

  it("sweeps the expired answers once full, keeping the live ones", async () => {
    const isIpBlocked = await fresh();
    for (let i = 0; i < 999; i++) {
      await isIpBlocked(`10.0.${i >> 8}.${i & 255}`);
    }
    vi.setSystemTime(new Date("2026-12-14T08:01:01Z"));
    await isIpBlocked("198.51.100.1"); // the 1000th, live
    await isIpBlocked("198.51.100.2"); // sweeps the 999 expired
    rpc.mockClear();

    await isIpBlocked("198.51.100.1");

    expect(rpc).not.toHaveBeenCalled();
  });

  it("starts over when full of live answers", async () => {
    const isIpBlocked = await fresh();
    for (let i = 0; i < 1000; i++) {
      await isIpBlocked(`10.0.${i >> 8}.${i & 255}`);
    }
    await isIpBlocked("198.51.100.1"); // clears the 1000 live answers
    rpc.mockClear();

    await isIpBlocked("10.0.0.0");
    await isIpBlocked("198.51.100.1");

    expect(rpc).toHaveBeenCalledTimes(1);
  });
});

describe("revokeLoginPass", () => {
  beforeEach(() => {
    rpc.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it("kills the passes deposited from the visitor's IP for the account", async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    const { revokeLoginPass } = await import("./login-pass");

    await revokeLoginPass({ email: "a@b.c" });

    expect(rpc).toHaveBeenCalledWith("revoke_login_pass", {
      p_secret: "secret",
      p_email: "a@b.c",
      p_auth_code: null,
      p_ip: "203.0.113.5",
    });
  });

  it("logs an RPC error and never throws", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "down" } });
    const { revokeLoginPass } = await import("./login-pass");

    await expect(
      revokeLoginPass({ authCode: "code" }),
    ).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalledWith(
      "login gate: revoke_login_pass failed",
      expect.anything(),
    );
  });
});
