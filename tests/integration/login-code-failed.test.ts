import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  createTestUser,
  deleteTestUser,
  serviceClient,
  type TestUser,
} from "./client";
import { localSupabaseEnv } from "./env";

// A wrong code typed in the app kills the pass deposited for it. Left alive,
// the pass (from network A, the app's visitor) would let the right code,
// sent straight to Supabase from network B within its 60 seconds, through:
// the gate sees two different IPs, as on the app's own path.

const SECRET = "local-login-pass-secret";
// Documentation addresses (RFC 5737), none used by another suite.
const NETWORK_A = "203.0.113.50";
const NETWORK_B = "203.0.113.51";

vi.mock("next/headers", () => ({
  headers: async () =>
    new Headers({
      "x-forwarded-for": `${NETWORK_A}, 10.0.0.1`,
      "x-vercel-ip-country": "FR",
      "user-agent": "Mozilla/5.0 Ami",
    }),
  cookies: async () => ({ getAll: () => [], set: () => {} }),
}));
vi.mock("@/lib/auth/rate-limit", () => ({
  authRateLimitError: vi.fn(async () => null),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
}));

const users: TestUser[] = [];

beforeAll(() => {
  const { url, anonKey } = localSupabaseEnv();
  process.env.NEXT_PUBLIC_SUPABASE_URL = url;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = anonKey;
  process.env.LOGIN_PASS_SECRET = SECRET;
});

// The direct sign-in below leaves an incident: marked processed as soon as
// the test ends, so the `security-incidents` cron job never bans or blocks.
afterEach(async () => {
  await serviceClient()
    .from("security_incidents")
    .update({ processed_at: new Date().toISOString() })
    .in(
      "user_id",
      users.map(user => user.id),
    )
    .is("processed_at", null);
});

afterAll(async () => {
  const db = serviceClient();
  await db.from("blocked_ips").delete().in("ip", [NETWORK_A, NETWORK_B]);
  for (const user of users) {
    await db.from("security_incidents").delete().eq("user_id", user.id);
    await db.from("app_refusals").delete().eq("user_id", user.id);
    await db.from("account_events").delete().eq("user_id", user.id);
    await db.from("approved_sessions").delete().eq("user_id", user.id);
    await db.from("login_passes").delete().eq("user_id", user.id);
    await deleteTestUser(user.id);
  }
});

/** A sign-in code for `email`, as the mail would carry it. */
async function codeFor(email: string): Promise<string> {
  const { data, error } = await serviceClient().auth.admin.generateLink({
    type: "magiclink",
    email,
  });
  if (error || !data.properties?.email_otp) {
    throw error ?? new Error("generateLink returned no code");
  }

  return data.properties.email_otp;
}

/** Any other code of the same length. */
function wrong(code: string): string {
  const last = (Number(code.at(-1)) + 1) % 10;

  return `${code.slice(0, -1)}${last}`;
}

describe("a wrong code in the app", () => {
  it("kills its pass: the right code sent straight from elsewhere is refused", async () => {
    const user = await createTestUser({ admin: false });
    users.push(user);
    const code = await codeFor(user.email);
    const { verifyCode } = await import("@/lib/auth/actions");
    const form = new FormData();
    form.set("email", user.email);
    form.set("token", wrong(code));

    expect(await verifyCode({}, form)).toEqual({
      error: "Code invalide ou expiré. Redemande un code.",
    });

    // Within the pass's 60 seconds, from another network, the right code.
    const { url, anonKey } = localSupabaseEnv();
    const res = await fetch(`${url}/auth/v1/verify`, {
      method: "POST",
      headers: {
        apikey: anonKey,
        "Content-Type": "application/json",
        "X-Forwarded-For": NETWORK_B,
      },
      body: JSON.stringify({ type: "email", email: user.email, token: code }),
    });
    const body = await res.json();

    expect(res.status).toBe(403);
    expect(body.msg ?? body.message).toBe("Connexion refusée");
    const { data: incidents } = await serviceClient()
      .from("security_incidents")
      .select("kind, ip")
      .eq("user_id", user.id)
      .order("id");
    expect(incidents).toEqual([{ kind: "out_of_app_login", ip: NETWORK_B }]);
  });
});
