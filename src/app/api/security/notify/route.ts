import { createHash, timingSafeEqual } from "node:crypto";

import { z } from "zod";

import { gateClient, loginPassSecret } from "@/lib/auth/login-pass";
import { alertEmail, INCIDENT_KINDS } from "@/lib/security/alert-email";
import { sendMail } from "@/lib/security/mailer";

// Called by pg_net for every processed incident (`process_security_incidents`):
// mails the owner an alert. The answer only lands in `net._http_response`, so
// it says how the call went and never what the incident was.

const Body = z.object({ incident_id: z.number().int().positive() });

const Notification = z.object({
  id: z.number(),
  kind: z.enum(INCIDENT_KINDS),
  occurred_at: z.string(),
  account_email: z.string().nullable(),
  ip: z.string().nullable(),
  ip_verified: z.boolean(),
  country: z.string().nullable(),
  city: z.string().nullable(),
  user_agent: z.string().nullable(),
  actions_taken: z.array(z.string()),
  owner_email: z.string().nullable(),
});

function answer(status: number, body: Record<string, unknown>): Response {
  return Response.json(body, { status });
}

/**
 * Compares the bearer token with the secret in constant time. Both are hashed
 * first so `timingSafeEqual` gets equal lengths and the time taken says
 * nothing of the secret's length either.
 */
function hasSecret(request: Request, secret: string): boolean {
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  const digest = (value: string) => createHash("sha256").update(value).digest();

  return timingSafeEqual(digest(token), digest(secret));
}

export async function POST(request: Request): Promise<Response> {
  const secret = process.env.SECURITY_NOTIFY_SECRET;
  if (!secret) {
    // No secret, no way to tell pg_net from anyone else: refuse everything,
    // with the answer a wrong secret gets, so the setup is not given away.
    console.error(
      "security notify: missing SECURITY_NOTIFY_SECRET, every call is refused",
    );
    return answer(401, { error: "unauthorized" });
  }

  if (!hasSecret(request, secret)) {
    return answer(401, { error: "unauthorized" });
  }

  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    return answer(400, { error: "bad_request" });
  }

  try {
    const { data, error } = await gateClient().rpc(
      "incident_for_notification",
      { p_secret: loginPassSecret(), p_incident_id: body.data.incident_id },
    );
    if (error) {
      throw new Error(`incident_for_notification failed: ${error.message}`, {
        cause: error,
      });
    }

    if (data === null) {
      return answer(404, { error: "not_found" });
    }

    const incident = Notification.parse(data);
    if (!incident.owner_email) {
      console.error("security notify: no owner (app_owner) to alert");
      return answer(500, { error: "no_owner" });
    }

    await sendMail(
      incident.owner_email,
      alertEmail({
        id: incident.id,
        kind: incident.kind,
        occurredAt: incident.occurred_at,
        email: incident.account_email,
        ip: incident.ip,
        ipVerified: incident.ip_verified,
        country: incident.country,
        city: incident.city,
        userAgent: incident.user_agent,
        actionsTaken: incident.actions_taken,
      }),
    );

    return answer(200, { sent: true });
  } catch (error) {
    console.error("security notify: alert not sent", error);
    return answer(500, { error: "not_sent" });
  }
}
