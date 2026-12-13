import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => vi.fn());

vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ rpc }) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));

import { depositLoginPass } from "./login-pass";

describe("depositLoginPass: the RPC's answer", () => {
  beforeEach(() => {
    rpc.mockReset();
    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
    process.env.LOGIN_PASS_SECRET = "secret";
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
