import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { POST } from "@/app/api/csp-report/route";
import { signInternalToken } from "@/lib/mcp/internal-token";
import { notifyViolations } from "@/lib/security/csp-notify";
import {
  anonClient,
  authedClient,
  createTestUser,
  deleteTestUser,
  serviceClient,
  type TestUser,
} from "./client";
import { localSql } from "./db";
import { localSupabaseEnv } from "./env";

// The e-mails about what the Content-Security-Policy blocked: their limits,
// held by the database, then the route browsers post to. Time passes by
// backdating the rows; the mail goes out through the local stack's Mailpit
// (SMTP on 54325, see config.toml), read back through its API.

/** What the route leaves for after its answer. */
const afterTasks = vi.hoisted(() => [] as Array<() => Promise<void>>);

vi.mock("next/server", async importOriginal => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (task: () => Promise<void>) => afterTasks.push(task),
}));

const MAILPIT = "http://127.0.0.1:54324";
const SERVER_SECRET = "local-login-pass-secret";
const HOST = "board-mate.app";
const DENIED = "42501";

let owner: TestUser;

interface Kind {
  directive: string;
  blocked: string;
}

const kind = (n: number): Kind => ({
  directive: "img-src",
  blocked: `https://n${n}.example`,
});

const violation = (n: number) => ({ ...kind(n), page: "/games", source: null });

function callReserve(
  { directive, blocked }: Kind,
  secret = SERVER_SECRET,
  client = anonClient(),
) {
  return client.rpc("reserve_csp_alert", {
    p_secret: secret,
    p_directive: directive,
    p_blocked: blocked,
  });
}

function callConfirm(
  id: number,
  secret = SERVER_SECRET,
  client = anonClient(),
) {
  return client.rpc("confirm_csp_alert", { p_secret: secret, p_id: id });
}

/** The attempt's id, or null when no e-mail may leave. */
async function reserve(asked: Kind): Promise<number | null> {
  const { data } = await callReserve(asked).throwOnError();

  return (data as { id: number } | null)?.id ?? null;
}

/** Reserves an alert that then leaves. */
async function reserveAndSend(asked: Kind): Promise<void> {
  const id = await reserve(asked);

  expect(id).not.toBeNull();
  await callConfirm(id as number).throwOnError();
}

function elapse(interval: string): void {
  localSql(
    `update public.csp_alerts
     set attempted_at = attempted_at - interval '${interval}'`,
  );
}

/** The attempts, in an order simultaneous ones do not change. */
async function rows() {
  const { data } = await serviceClient()
    .from("csp_alerts")
    .select("directive, blocked, sent")
    .order("blocked")
    .throwOnError();

  return data;
}

interface MailpitSummary {
  ID: string;
  Subject: string;
}

async function ownerMails(): Promise<MailpitSummary[]> {
  const query = encodeURIComponent(`to:${owner.email}`);
  const res = await fetch(`${MAILPIT}/api/v1/search?query=${query}`);
  const body = (await res.json()) as { messages: MailpitSummary[] };

  return body.messages;
}

/** The single message the owner got. */
function onlyOwnerMail(): Promise<MailpitSummary> {
  return vi.waitFor(async () => {
    const mails = await ownerMails();
    expect(mails).toHaveLength(1);

    return mails[0];
  });
}

/** Deletes the test owner's messages, and no other: the inbox is shared. */
async function dropOwnerMails(): Promise<void> {
  const ids = (await ownerMails()).map(mail => mail.ID);

  // An empty list would delete every message.
  if (ids.length > 0) {
    await fetch(`${MAILPIT}/api/v1/messages`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ IDs: ids }),
    });
  }
}

beforeAll(async () => {
  const { url, anonKey } = localSupabaseEnv();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", url);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", anonKey);
  owner = await createTestUser({ admin: false });
  await serviceClient()
    .from("app_owner")
    .insert({ user_id: owner.id })
    .throwOnError();
});

beforeEach(async () => {
  vi.stubEnv("LOGIN_PASS_SECRET", SERVER_SECRET);
  // Pinned to the local Mailpit, whatever the shell says: a test must never
  // reach a real relay (only prod sends e-mails).
  vi.stubEnv("SMTP_HOST", "127.0.0.1");
  vi.stubEnv("SMTP_PORT", "54325");
  vi.stubEnv("SMTP_FROM", "Boardmate <alertes@boardmate.test>");
  vi.stubEnv("SMTP_USER", undefined);
  vi.stubEnv("SMTP_PASS", undefined);
  vi.spyOn(console, "warn").mockReturnValue();
  vi.spyOn(console, "error").mockReturnValue();
  localSql("delete from public.csp_alerts");
  await dropOwnerMails();
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  localSql("delete from public.csp_alerts");
  await dropOwnerMails();
  await serviceClient().from("app_owner").delete().eq("user_id", owner.id);
  await serviceClient().from("login_passes").delete().eq("user_id", owner.id);
  await serviceClient()
    .from("approved_sessions")
    .delete()
    .eq("user_id", owner.id);
  await serviceClient().from("account_events").delete().eq("user_id", owner.id);
  await deleteTestUser(owner.id);
  vi.unstubAllEnvs();
});

describe("reserve_csp_alert: one e-mail per kind of violation", () => {
  it("gives the attempt's id and the owner's address", async () => {
    const { data } = await callReserve(kind(1));

    expect(data).toEqual({
      id: expect.any(Number),
      owner_email: owner.email,
    });
  });

  it("stays silent for 30 days, then may alert again", async () => {
    await reserveAndSend(kind(1));
    expect(await reserve(kind(1))).toBeNull();

    elapse("29 days 23 hours");
    expect(await reserve(kind(1))).toBeNull();

    elapse("2 hours");
    expect(await reserve(kind(1))).not.toBeNull();
  });

  it("tells two directives, or two origins, apart", async () => {
    expect(await reserve(kind(1))).not.toBeNull();
    expect(await reserve({ ...kind(1), directive: "font-src" })).not.toBeNull();
    expect(await reserve(kind(2))).not.toBeNull();
  });

  it("gives one e-mail to simultaneous reports of a kind", async () => {
    const ids = await Promise.all(
      Array.from({ length: 8 }, () => reserve(kind(1))),
    );

    expect(ids.filter(id => id !== null)).toHaveLength(1);
  });
});

describe("reserve_csp_alert: three e-mails a day at most", () => {
  it("holds against simultaneous reports of different kinds", async () => {
    const ids = await Promise.all(
      Array.from({ length: 8 }, (_, n) => reserve(kind(n))),
    );

    expect(ids.filter(id => id !== null)).toHaveLength(3);
    expect(await rows()).toHaveLength(3);
  });

  it("counts over 24 rolling hours", async () => {
    await Promise.all([1, 2, 3].map(n => reserve(kind(n))));

    elapse("23 hours");
    expect(await reserve(kind(4))).toBeNull();

    elapse("2 hours");
    expect(await reserve(kind(4))).not.toBeNull();
  });
});

describe("reserve_csp_alert: an attempt nobody confirmed", () => {
  it("gives its kind back after an hour, not before", async () => {
    await reserve(kind(1));

    elapse("59 minutes");
    expect(await reserve(kind(1))).toBeNull();

    elapse("2 minutes");
    await reserveAndSend(kind(1));

    // This one left: silence again.
    elapse("61 minutes");
    expect(await reserve(kind(1))).toBeNull();
  });

  it("still counts in the three of the day", async () => {
    await Promise.all([1, 2, 3].map(n => reserve(kind(n))));
    elapse("2 hours");

    expect(await reserve(kind(1))).toBeNull();
    expect(await reserve(kind(4))).toBeNull();
  });
});

describe("the size of csp_alerts", () => {
  it("purges what is older than 30 days", async () => {
    await reserve(kind(1));
    elapse("31 days");
    await reserve(kind(2));

    expect(await rows()).toEqual([{ ...kind(2), sent: false }]);
  });

  it("never exceeds 90 rows, however many reports come", async () => {
    // 35 days, five new kinds a day.
    localSql(`do $$
      begin
        for v_day in 1..35 loop
          update public.csp_alerts
          set attempted_at = attempted_at - interval '1 day';
          for v_n in 1..5 loop
            perform public.reserve_csp_alert(
              '${SERVER_SECRET}', 'img-src',
              'https://' || v_day || '-' || v_n || '.example');
          end loop;
        end loop;
      end $$`);

    expect(await rows()).toHaveLength(90);
  });

  it("refuses an origin that is too long", async () => {
    const { error } = await callReserve({
      directive: "img-src",
      blocked: "a".repeat(101),
    });

    expect(error?.code).toBe("23514");
  });
});

describe("rights on the alerts", () => {
  it("lets no visitor, signed in or not, touch the table", async () => {
    for (const client of [anonClient(), authedClient(owner.accessToken)]) {
      const read = await client.from("csp_alerts").select("id");
      const write = await client.from("csp_alerts").insert({
        ...kind(1),
        attempted_at: new Date().toISOString(),
      });

      expect(read.error?.code).toBe(DENIED);
      expect(write.error?.code).toBe(DENIED);
    }
  });

  it("refuses a wrong server secret", async () => {
    const id = (await reserve(kind(1))) as number;

    expect((await callReserve(kind(2), "wrong")).error?.code).toBe(DENIED);
    expect((await callConfirm(id, "wrong")).error?.code).toBe(DENIED);
    expect(await rows()).toEqual([{ ...kind(1), sent: false }]);
  });

  it("refuses the connector token", async () => {
    const connector = authedClient(signInternalToken(owner.id));
    const reserved = await callReserve(kind(1), SERVER_SECRET, connector);
    const confirmed = await callConfirm(1, SERVER_SECRET, connector);

    expect(reserved.error?.code).toBe("BMMCP");
    expect(confirmed.error?.code).toBe("BMMCP");
  });
});

describe("notifyViolations", () => {
  it("mails the owner once, and records it as sent", async () => {
    await notifyViolations([violation(1)], new Date());
    await notifyViolations([violation(1)], new Date());

    const { ID, Subject } = await onlyOwnerMail();

    expect(Subject).toBe("Boardmate — contenu bloqué (img-src)");
    expect(await rows()).toEqual([{ ...kind(1), sent: true }]);
    expect(console.error).not.toHaveBeenCalled();

    const res = await fetch(`${MAILPIT}/api/v1/message/${ID}`);
    const mail = await res.json();

    expect(mail.Text).toContain("Page : /games");
    expect(mail.Text).toContain("https[://]n1[.]example");
    expect(mail.HTML).toContain("<li>Page : /games</li>");
  });

  it("leaves an e-mail that failed to be tried again", async () => {
    // Nothing listens there: the connection is refused at once.
    vi.stubEnv("SMTP_PORT", "1");
    await notifyViolations([violation(1), violation(2)], new Date());

    expect(console.error).toHaveBeenCalledTimes(2);
    expect(console.error).toHaveBeenCalledWith(
      "csp alert not sent:",
      expect.stringContaining("ECONNREFUSED"),
    );
    expect(await rows()).toEqual([
      { ...kind(1), sent: false },
      { ...kind(2), sent: false },
    ]);
  });

  it("keeps the owner's address out of the logs", async () => {
    // The relay's refusal quotes the sender or the recipient.
    vi.stubEnv("SMTP_FROM", "not an address@@");
    await notifyViolations([violation(1)], new Date());

    const logged = JSON.stringify([
      vi.mocked(console.warn).mock.calls,
      vi.mocked(console.error).mock.calls,
    ]);

    expect(console.error).toHaveBeenCalledTimes(1);
    expect(logged).not.toContain("@");
  });

  it("only logs where there is no relay, and reserves nothing", async () => {
    vi.stubEnv("SMTP_HOST", undefined);
    await notifyViolations([violation(1)], new Date());

    expect(console.warn).toHaveBeenCalledWith(
      "csp violation",
      JSON.stringify(violation(1)),
    );
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringContaining("no SMTP relay"),
    );
    expect(await rows()).toEqual([]);
  });

  it("logs a refusal of the database, and sends nothing", async () => {
    vi.stubEnv("LOGIN_PASS_SECRET", "wrong");
    await notifyViolations([violation(1)], new Date());

    expect(console.error).toHaveBeenCalledWith(
      "csp alert not sent:",
      expect.stringContaining("secret"),
    );
    expect(await ownerMails()).toEqual([]);
  });

  it("uses up no attempt when no owner is set", async () => {
    const owners = serviceClient().from("app_owner");
    await owners.delete().eq("user_id", owner.id).throwOnError();

    try {
      await notifyViolations([violation(1)], new Date());

      expect(console.error).toHaveBeenCalledWith(
        "csp alert not sent:",
        expect.stringContaining("no owner to alert"),
      );
      expect(await rows()).toEqual([]);
    } finally {
      await serviceClient()
        .from("app_owner")
        .insert({ user_id: owner.id })
        .throwOnError();
    }
  });
});

describe("POST /api/csp-report", () => {
  /** Posts `body` as a browser would; the answer is always an empty 204. */
  async function post(body: BodyInit): Promise<void> {
    const res = await POST(
      new Request(`https://${HOST}/api/csp-report`, {
        method: "POST",
        headers: { host: HOST, "Content-Type": "application/csp-report" },
        body,
        duplex: "half",
      } as RequestInit),
    );

    expect(res.status).toBe(204);
    expect(await res.text()).toBe("");
  }

  async function runAfterTasks(): Promise<void> {
    await Promise.all(afterTasks.splice(0).map(task => task()));
  }

  it("mails one alert for a violation reported in both formats", async () => {
    const page = `https://${HOST}/games/42?state=s`;
    const file = "https://evil.example/x.js?token=t";
    await post(
      JSON.stringify({
        "csp-report": {
          "document-uri": page,
          "effective-directive": "script-src-elem",
          "blocked-uri": file,
        },
      }),
    );
    await post(
      JSON.stringify([
        {
          type: "csp-violation",
          body: {
            documentURL: page,
            effectiveDirective: "script-src-elem",
            blockedURL: file,
          },
        },
      ]),
    );

    expect(await ownerMails()).toEqual([]);
    await runAfterTasks();

    const { Subject } = await onlyOwnerMail();

    expect(Subject).toBe("Boardmate — contenu bloqué (script-src-elem)");
    expect(console.warn).toHaveBeenCalledExactlyOnceWith(
      "csp violation",
      JSON.stringify({
        directive: "script-src-elem",
        blocked: "https://evil.example",
        page: "/games/[id]",
        source: null,
      }),
    );
  });

  it("gives junk the same answer, and does nothing with it", async () => {
    const cutShort = new ReadableStream({
      start(controller) {
        controller.error(new Error("connection lost"));
      },
    });

    await post("{not json");
    await post("x".repeat(70_000));
    await post(cutShort);

    expect(afterTasks).toEqual([]);
    expect(console.warn).toHaveBeenCalledExactlyOnceWith(
      "csp report ignored: body too big",
    );
  });
});
