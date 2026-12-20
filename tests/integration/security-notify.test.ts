import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { POST } from "@/app/api/security/notify/route";
import { signInternalToken } from "@/lib/mcp/internal-token";
import { updateSession } from "@/lib/supabase/proxy";
import {
  anonClient,
  authedClient,
  createTestUser,
  deleteTestUser,
  serviceClient,
  type TestUser,
} from "./client";
import { localSupabaseEnv } from "./env";

// The route pg_net calls for each processed incident
// (`process_security_incidents`), called here as pg_net calls it: a bearer
// secret and `{"incident_id": …}`. The mail goes out through the local stack's
// Mailpit (SMTP on 54325, see config.toml), read back through its API.

const MAILPIT = "http://127.0.0.1:54324";
const SERVER_SECRET = "local-login-pass-secret";
// CI's value when set (ci.yml), else the same local test value.
const NOTIFY_SECRET =
  process.env.SECURITY_NOTIFY_SECRET ?? "local-security-notify-secret";
const SITE = "http://localhost:3000";
// A documentation address (RFC 5737), used by no other suite.
const IP = "203.0.113.60";

let owner: TestUser;
let target: TestUser;
let incidentId: number;
const users: TestUser[] = [];

function notify(
  body: unknown,
  authorization: string | null = `Bearer ${NOTIFY_SECRET}`,
): Promise<Response> {
  return POST(
    new Request(`${SITE}/api/security/notify`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(authorization ? { Authorization: authorization } : {}),
      },
      body: JSON.stringify(body),
    }),
  );
}

interface MailpitSummary {
  ID: string;
  Subject: string;
  To: Array<{ Address: string }>;
}

async function mailsTo(address: string): Promise<MailpitSummary[]> {
  const res = await fetch(
    `${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${address}`)}`,
  );
  const body = (await res.json()) as { messages: MailpitSummary[] };

  return body.messages;
}

beforeAll(async () => {
  const { url, anonKey } = localSupabaseEnv();
  process.env.NEXT_PUBLIC_SUPABASE_URL = url;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = anonKey;
  process.env.SITE_URL = SITE;
  process.env.LOGIN_PASS_SECRET = SERVER_SECRET;
  process.env.SECURITY_NOTIFY_SECRET = NOTIFY_SECRET;
  // Pinned to the local Mailpit, whatever the shell says: a test must never
  // reach a real relay (only prod sends e-mails).
  process.env.SMTP_HOST = "127.0.0.1";
  process.env.SMTP_PORT = "54325";
  process.env.SMTP_FROM = "Boardmate <alertes@boardmate.test>";
  delete process.env.SMTP_USER;
  delete process.env.SMTP_PASS;

  owner = await createTestUser({ admin: false });
  target = await createTestUser({ admin: false });
  users.push(owner, target);

  const db = serviceClient();
  const { error: ownerError } = await db
    .from("app_owner")
    .insert({ user_id: owner.id });
  if (ownerError) {
    throw ownerError;
  }

  // Already processed: the `security-incidents` cron job leaves it alone, so
  // it never bans the account nor blocks the IP.
  const now = new Date().toISOString();
  const { data, error } = await db
    .from("security_incidents")
    .insert({
      kind: "foreign_login",
      occurred_at: now,
      processed_at: now,
      user_id: target.id,
      email: target.email,
      ip: IP,
      // A foreign login's IP is the pass's: verified.
      ip_verified: true,
      country: "BE",
      city: "Liège",
      user_agent: "Mozilla/5.0 (Windows NT 10.0) Firefox/140.0",
    })
    .select("id")
    .single();
  if (error) {
    throw error;
  }
  incidentId = data.id;
});

afterAll(async () => {
  const db = serviceClient();
  await db.from("app_owner").delete().eq("user_id", owner.id);
  await db.from("blocked_ips").delete().eq("ip", IP);
  const ids = (await mailsTo(owner.email)).map(mail => mail.ID);
  if (ids.length > 0) {
    await fetch(`${MAILPIT}/api/v1/messages`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ IDs: ids }),
    });
  }
  for (const user of users) {
    await db.from("security_incidents").delete().eq("user_id", user.id);
    await db.from("account_events").delete().eq("user_id", user.id);
    await db.from("approved_sessions").delete().eq("user_id", user.id);
    await db.from("login_passes").delete().eq("user_id", user.id);
    await deleteTestUser(user.id);
  }
});

describe("POST /api/security/notify", () => {
  it.each([
    ["no Authorization header", null],
    ["a wrong secret", "Bearer not-the-secret"],
    ["the secret without its scheme", NOTIFY_SECRET],
  ])("answers 401 to %s, and sends nothing", async (_, authorization) => {
    const res = await notify({ incident_id: incidentId }, authorization);

    expect(res.status).toBe(401);
    expect(await mailsTo(owner.email)).toEqual([]);
  });

  it("answers 400 to a body without a valid incident id", async () => {
    for (const body of [{}, { incident_id: "1" }, { incident_id: -1 }]) {
      expect((await notify(body)).status).toBe(400);
    }
  });

  it("answers 404 to an unknown incident, and says nothing of it", async () => {
    const res = await notify({ incident_id: 2_000_000_000 });

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
  });

  it("mails the owner, with the incident's subject and link", async () => {
    const res = await notify({ incident_id: incidentId });

    expect(res.status).toBe(200);
    // The answer goes back to pg_net's log: no incident data in it.
    expect(await res.json()).toEqual({ sent: true });

    const mails = await vi.waitFor(async () => {
      const found = await mailsTo(owner.email);
      expect(found).toHaveLength(1);
      return found;
    });
    expect(mails[0].Subject).toBe("Boardmate — connexion depuis l'étranger");
    expect(mails[0].To.map(to => to.Address)).toEqual([owner.email]);

    const mail = await (
      await fetch(`${MAILPIT}/api/v1/message/${mails[0].ID}`)
    ).json();
    expect(mail.Text).toContain(`${SITE}/admin/incidents/${incidentId}`);
    // Defanged (the address may be the intruder's choice).
    expect(mail.Text).toContain(target.email.replaceAll(".", "[.]"));
    expect(mail.Text).toContain(IP);
    expect(mail.Text).not.toContain("non vérifiée");
    expect(mail.Text).toContain("Liège");
  });

  it("refuses everything without SECURITY_NOTIFY_SECRET, as a bad secret", async () => {
    delete process.env.SECURITY_NOTIFY_SECRET;
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      // Same answer as a wrong secret: the caller learns nothing of the setup.
      const res = await notify({ incident_id: incidentId }, "Bearer ");
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "unauthorized" });
      expect(spy).toHaveBeenCalledWith(
        expect.stringMatching(/SECURITY_NOTIFY_SECRET/),
      );
    } finally {
      spy.mockRestore();
      process.env.SECURITY_NOTIFY_SECRET = NOTIFY_SECRET;
    }
  });
});

describe("POST /api/security/notify, when the alert cannot go out", () => {
  it("answers 500 no_owner when no owner is set, and logs it", async () => {
    const db = serviceClient();
    await db.from("app_owner").delete().eq("user_id", owner.id);
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      const res = await notify({ incident_id: incidentId });

      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ error: "no_owner" });
      expect(spy).toHaveBeenCalledWith(expect.stringMatching(/app_owner/));
    } finally {
      spy.mockRestore();
      await db.from("app_owner").insert({ user_id: owner.id });
    }
  });

  it("answers 500 not_sent when the SMTP relay cannot be reached", async () => {
    // Nothing listens there: the connection is refused at once.
    process.env.SMTP_PORT = "1";
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      const res = await notify({ incident_id: incidentId });

      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ error: "not_sent" });
      expect(spy).toHaveBeenCalledWith(
        "security notify: alert not sent",
        expect.any(Error),
      );
    } finally {
      spy.mockRestore();
      process.env.SMTP_PORT = "54325";
    }
  });
});

describe("the proxy", () => {
  it("lets pg_net, which has no session cookie, reach the route", async () => {
    const res = await updateSession(
      new NextRequest(`${SITE}/api/security/notify`, { method: "POST" }),
    );

    expect(res.headers.get("location")).toBeNull();
    expect(res.status).toBe(200);
  });
});

describe("incident_for_notification", () => {
  it("says whether the incident's IP is verified", async () => {
    const { data, error } = await anonClient().rpc(
      "incident_for_notification",
      { p_secret: SERVER_SECRET, p_incident_id: incidentId },
    );

    expect(error).toBeNull();
    expect(data).toMatchObject({ ip: IP, ip_verified: true });
  });

  it("refuses a wrong server secret", async () => {
    const { error } = await anonClient().rpc("incident_for_notification", {
      p_secret: "wrong",
      p_incident_id: incidentId,
    });

    expect(error?.code).toBe("42501");
  });

  it("refuses the connector token", async () => {
    const { error } = await authedClient(signInternalToken(owner.id)).rpc(
      "incident_for_notification",
      { p_secret: SERVER_SECRET, p_incident_id: incidentId },
    );

    expect(error?.code).toBe("BMMCP");
  });
});
