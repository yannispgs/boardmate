import { headers } from "next/headers";

import { gateClient, loginPassSecret } from "@/lib/auth/login-pass";
import { formatRetryDelay } from "@/lib/auth/retry-delay";

export interface RateLimitResult {
  allowed: boolean;
  /** Seconds to wait before retrying, when not allowed. */
  retryAfterS: number;
}

/**
 * Identifies the client by the request IP. Vercel/proxies set
 * `x-forwarded-for`; locally it may be absent, in which case all callers share
 * one bucket (acceptable for dev).
 */
async function clientId(): Promise<string> {
  const h = await headers();

  return (
    h.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    h.get("x-real-ip") ||
    "local"
  );
}

/** What a client is counted for, each with its own limits in the database. */
type LimitedAction = "auth" | "mcp-register";

/**
 * Enforces the app-level rate limit of `action` for the current request (see
 * the `enforce_rate_limit` migration, which holds the limits: past so many
 * requests a minute → escalating block). Fails open, logged, if the limiter errors — Supabase's own
 * coarse limits remain the backstop — so a limiter glitch never locks
 * legitimate users out.
 */
export async function enforceRateLimit(
  action: LimitedAction,
): Promise<RateLimitResult> {
  // Production only. Previews/local stay unthrottled (easier to test, and
  // previews aren't the public surface). VERCEL_ENV is "production" only on the
  // prod deployment.
  if (process.env.VERCEL_ENV !== "production") {
    return { allowed: true, retryAfterS: 0 };
  }
  try {
    const { data, error } = await gateClient().rpc("enforce_rate_limit", {
      p_secret: loginPassSecret(),
      p_action: action,
      p_client: await clientId(),
    });
    if (error) {
      throw error;
    }

    const row = data[0];

    return {
      allowed: row?.allowed ?? true,
      retryAfterS: row?.retry_after_s ?? 0,
    };
  } catch (error) {
    console.error("rate limit: enforce_rate_limit failed", error);

    return { allowed: true, retryAfterS: 0 };
  }
}

/**
 * Enforces the auth rate limit and, when the caller is throttled, returns the
 * user-facing error message (with the retry delay); otherwise `null`. Lets the
 * auth actions guard themselves with a single call instead of repeating the
 * check + message.
 */
export async function authRateLimitError(): Promise<string | null> {
  const limit = await enforceRateLimit("auth");
  if (limit.allowed) {
    return null;
  }
  return `Trop de tentatives. Réessaie dans ${formatRetryDelay(limit.retryAfterS)}.`;
}
