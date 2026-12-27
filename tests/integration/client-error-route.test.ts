import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "@/app/api/client-error/route";
import { createClient } from "@/lib/supabase/server";

import {
  createTestUser,
  deleteTestUser,
  depositLoginPass,
  type TestUser,
} from "./client";
import { localSupabaseEnv } from "./env";

// The session check of /api/client-error, on the real auth server: it is what
// keeps the logs from being filled by anyone.

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string) => jar.set(name, value),
  }),
}));

function report(): Request {
  return new Request("http://localhost:3000/api/client-error", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ context: "test", path: "/p", message: "boom" }),
  });
}

describe("POST /api/client-error", () => {
  let user: TestUser;

  beforeEach(async () => {
    const { url, anonKey } = localSupabaseEnv();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", url);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", anonKey);
    user = await createTestUser();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    jar.clear();
    await deleteTestUser(user.id);
  });

  it("logs nothing without a session", async () => {
    const response = await POST(report());

    expect(response.status).toBe(204);
    expect(console.error).not.toHaveBeenCalled();
  });

  it("logs the report of a signed-in account, up to its budget", async () => {
    const supabase = await createClient();
    await depositLoginPass(user.email);
    const { error } = await supabase.auth.signInWithPassword({
      email: user.email,
      password: "test-password-123456",
    });

    expect(error).toBeNull();

    const responses = [];
    for (let i = 0; i < 31; i++) {
      responses.push(await POST(report()));
    }

    expect(responses.every(({ status }) => status === 204)).toBe(true);
    expect(console.error).toHaveBeenCalledTimes(30);
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining(`"userId":"${user.id}"`),
    );
  });
});
