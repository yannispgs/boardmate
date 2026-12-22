import { createClient } from "@supabase/supabase-js";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { isGateRefusal } from "@/lib/auth/gate-refusal";
import {
  createTestUser,
  deleteTestUser,
  serviceClient,
  type TestUser,
} from "./client";
import { localSupabaseEnv } from "./env";

// The app's side of the login gate: the server functions that deposit a pass,
// report a refusal and check the visitor's IP, called as the app calls them.

// The request the server functions read their origin from; set per test.
let requestHeaders = new Headers();
vi.mock("next/headers", () => ({
  headers: async () => requestHeaders,
}));

const SECRET = "local-login-pass-secret";
// Documentation addresses (RFC 5737), none used by another suite.
const VISITOR_IP = "203.0.113.40";
const BLOCKED_IP = "203.0.113.41";
const PASSWORD = "test-password-123456";

const users: TestUser[] = [];

async function freshUser(): Promise<TestUser> {
  const user = await createTestUser({ admin: false });
  users.push(user);

  return user;
}

async function passesOf(userId: string) {
  const { data, error } = await serviceClient()
    .from("login_passes")
    .select("*")
    .eq("user_id", userId)
    .order("id");
  if (error) {
    throw error;
  }

  return data;
}

function visitorFrom(ip: string): Headers {
  return new Headers({
    "x-forwarded-for": `${ip}, 10.0.0.1`,
    "x-vercel-ip-country": "FR",
    "x-vercel-ip-city": "Saint-%C3%89tienne",
    "user-agent": "Mozilla/5.0 Ami",
  });
}

async function loginPass() {
  return import("@/lib/auth/login-pass");
}

beforeAll(() => {
  const { url, anonKey } = localSupabaseEnv();
  process.env.NEXT_PUBLIC_SUPABASE_URL = url;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = anonKey;
  process.env.LOGIN_PASS_SECRET = SECRET;
});

// A direct sign-in below is refused with an incident; marked processed at
// once so the `security-incidents` cron job never bans or blocks over it.
afterEach(async () => {
  vi.restoreAllMocks();
  requestHeaders = new Headers();
  if (users.length > 0) {
    await serviceClient()
      .from("security_incidents")
      .update({ processed_at: new Date().toISOString() })
      .in(
        "user_id",
        users.map(user => user.id),
      )
      .is("processed_at", null);
  }
});

afterAll(async () => {
  const db = serviceClient();
  await db.from("blocked_ips").delete().in("ip", [VISITOR_IP, BLOCKED_IP]);
  for (const user of users) {
    await db.from("security_incidents").delete().eq("user_id", user.id);
    await db.from("app_refusals").delete().eq("user_id", user.id);
    await db.from("account_events").delete().eq("user_id", user.id);
    await db.from("approved_sessions").delete().eq("user_id", user.id);
    await db.from("login_passes").delete().eq("user_id", user.id);
    await deleteTestUser(user.id);
  }
});

describe("depositLoginPass", () => {
  it("deposits a pass carrying the visitor's origin", async () => {
    const user = await freshUser();
    requestHeaders = visitorFrom(VISITOR_IP);
    const { depositLoginPass } = await loginPass();

    expect(await depositLoginPass({ via: "otp", email: user.email })).toBe(
      "ok",
    );

    expect((await passesOf(user.id)).at(-1)).toEqual(
      expect.objectContaining({
        via: "otp",
        ip: VISITOR_IP,
        country: "FR",
        city: "Saint-Étienne",
        user_agent: "Mozilla/5.0 Ami",
        consumed_at: null,
      }),
    );
  });

  it("deposits no pass from a blocked IP", async () => {
    const user = await freshUser();
    await serviceClient()
      .from("blocked_ips")
      .upsert({ ip: BLOCKED_IP, reason: "test" });
    requestHeaders = visitorFrom(BLOCKED_IP);
    const { depositLoginPass } = await loginPass();
    const before = (await passesOf(user.id)).length;

    expect(await depositLoginPass({ via: "otp", email: user.email })).toBe(
      "blocked_ip",
    );
    expect(await passesOf(user.id)).toHaveLength(before);
  });

  it("answers unknown for an address with no account", async () => {
    const { depositLoginPass } = await loginPass();

    expect(
      await depositLoginPass({ via: "otp", email: "nobody-here@example.com" }),
    ).toBe("unknown");
  });

  it("deposits locally, where no header names the visitor", async () => {
    const user = await freshUser();
    const { depositLoginPass } = await loginPass();

    expect(await depositLoginPass({ via: "otp", email: user.email })).toBe(
      "ok",
    );
    expect((await passesOf(user.id)).at(-1)).toEqual(
      expect.objectContaining({ ip: null, country: null, city: null }),
    );
  });

  it("refuses to run without LOGIN_PASS_SECRET, saying so", async () => {
    const { depositLoginPass } = await loginPass();
    delete process.env.LOGIN_PASS_SECRET;

    try {
      await expect(
        depositLoginPass({ via: "otp", email: "x@example.com" }),
      ).rejects.toThrow(/LOGIN_PASS_SECRET/);
    } finally {
      process.env.LOGIN_PASS_SECRET = SECRET;
    }
  });

  it("a pass deposited for a wrong code expires and does not let a later direct sign-in through", async () => {
    const user = await freshUser();
    const { depositLoginPass } = await loginPass();
    // The app deposits, then the visitor's code turns out wrong: the pass is
    // left unused.
    expect(await depositLoginPass({ via: "otp", email: user.email })).toBe(
      "ok",
    );
    const pass = (await passesOf(user.id)).at(-1);
    // Its 60 seconds go by.
    await serviceClient()
      .from("login_passes")
      .update({ expires_at: new Date(Date.now() - 1000).toISOString() })
      .eq("id", pass?.id ?? 0);

    // Signed in directly, through supabase-js as an intruder would: the error
    // the app's own client would get, run through the app's own check.
    const { url, anonKey } = localSupabaseEnv();
    const intruder = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { "X-Forwarded-For": "203.0.113.42" } },
    });
    const { data, error } = await intruder.auth.signInWithPassword({
      email: user.email,
      password: PASSWORD,
    });

    expect(data.session).toBeNull();
    expect(error?.status).toBe(403);
    expect(error?.message).toBe("Connexion refusée");
    expect(isGateRefusal(error)).toBe(true);
    expect((await passesOf(user.id)).at(-1)?.consumed_at).toBeNull();
  });
});

describe("reportAppRefusal", () => {
  it("records a refusal the app saw, by address", async () => {
    const user = await freshUser();
    const { reportAppRefusal } = await loginPass();

    await reportAppRefusal({ email: user.email });

    const { data } = await serviceClient()
      .from("app_refusals")
      .select("user_id")
      .eq("user_id", user.id);
    expect(data).toEqual([{ user_id: user.id }]);
  });
});

describe("isIpBlocked", () => {
  it("is never true without an IP (local dev)", async () => {
    const { isIpBlocked } = await loginPass();

    expect(await isIpBlocked(null)).toBe(false);
  });

  it("is true for a blocked IP, and remembered for 60 seconds", async () => {
    const db = serviceClient();
    await db.from("blocked_ips").upsert({ ip: VISITOR_IP, reason: "test" });
    const { isIpBlocked } = await loginPass();
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now);

    expect(await isIpBlocked(VISITOR_IP)).toBe(true);

    await db.from("blocked_ips").delete().eq("ip", VISITOR_IP);
    vi.spyOn(Date, "now").mockReturnValue(now + 59_000);
    expect(await isIpBlocked(VISITOR_IP)).toBe(true);

    vi.spyOn(Date, "now").mockReturnValue(now + 61_000);
    expect(await isIpBlocked(VISITOR_IP)).toBe(false);
  });
});
