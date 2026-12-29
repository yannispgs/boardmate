import "server-only";

import { createClient } from "@supabase/supabase-js";
import { headers } from "next/headers";

import { clientOrigin } from "@/lib/auth/client-origin";
import { requirePublicEnv } from "@/lib/env";
import type { Database } from "@/lib/supabase/database.types";

/** How the session about to be opened is asked for (`login_passes.via`). */
export type LoginPassVia = "otp" | "link" | "email_change";

const ANSWERS = ["ok", "blocked_ip", "unknown"] as const;

export type LoginPassAnswer = (typeof ANSWERS)[number];

function isLoginPassAnswer(value: unknown): value is LoginPassAnswer {
  return ANSWERS.includes(value as LoginPassAnswer);
}

/**
 * The account a sign-in is for: its address, or — for an e-mail link, whose
 * address the server does not know — the link's PKCE code.
 */
export interface LoginTarget {
  email?: string;
  authCode?: string;
}

/**
 * The secret the RPCs of the login gate check (Vault keeps its SHA-256 only).
 * Server-side only, never `NEXT_PUBLIC_`. Missing is a setup fault, said as
 * such: without it every sign-in would be refused by the gate.
 */
export function loginPassSecret(): string {
  const secret = process.env.LOGIN_PASS_SECRET;
  if (!secret) {
    throw new Error(
      "Missing LOGIN_PASS_SECRET: the server cannot deposit login passes, so " +
        "the login gate refuses every sign-in. Set it (see .env.example).",
    );
  }

  return secret;
}

/**
 * A bare anon client, without the visitor's session: these RPCs are granted
 * to `anon` and locked by the secret, and must not depend on (or refresh) a
 * session cookie.
 */
export function gateClient() {
  const { supabaseUrl, supabaseAnonKey } = requirePublicEnv();

  return createClient<Database>(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

// The generated types read SQL's nullable `text` arguments as `string`.
const NULL = null as unknown as string;

/**
 * Deposits the login pass that lets the `login_gate` hook approve the session
 * the very next auth call opens, with the visitor's origin (IP, country, city,
 * browser) taken from the request. Call it just before that call: a pass
 * lives 60 seconds and serves once. Throws when the pass could not be
 * deposited (no secret, RPC error, unexpected answer): callers turn that into
 * their ordinary failure, since the gate would refuse the session anyway.
 *
 * An `email_change` pass serves for one address and one send of codes only, those
 * of `change`, and comes after `retireCurrentAddressCode`. The send is the one
 * whose current address's code was verified: its date is read before that.
 */
export async function depositLoginPass(
  input: LoginTarget & {
    via: LoginPassVia;
    change?: { newEmail: string; sentAt: string };
  },
): Promise<LoginPassAnswer> {
  const secret = loginPassSecret();
  const origin = clientOrigin(await headers());
  const { data, error } = await gateClient().rpc("issue_login_pass", {
    p_secret: secret,
    p_via: input.via,
    p_email: input.email ?? NULL,
    p_auth_code: input.authCode ?? NULL,
    p_ip: origin.ip,
    p_country: origin.country ?? NULL,
    p_city: origin.city ?? NULL,
    p_user_agent: origin.userAgent ?? NULL,
    ...(input.change
      ? {
          p_new_email: input.change.newEmail,
          p_change_sent_at: input.change.sentAt,
        }
      : {}),
  });
  if (error) {
    throw new Error(`issue_login_pass failed: ${error.message}`, {
      cause: error,
    });
  }

  if (!isLoginPassAnswer(data)) {
    throw new Error(
      `issue_login_pass gave an unexpected answer: ${JSON.stringify(data)}`,
    );
  }

  return data;
}

/**
 * Retires the code mailed to the account's current address, once verified.
 * Called before the `email_change` pass is deposited. Throws when it could not
 * be done, like the deposit.
 */
export async function retireCurrentAddressCode(email: string): Promise<void> {
  const { error } = await gateClient().rpc("retire_current_address_code", {
    p_secret: loginPassSecret(),
    p_email: email,
  });
  if (error) {
    throw new Error(`retire_current_address_code failed: ${error.message}`, {
      cause: error,
    });
  }
}

/**
 * Tells the database the gate refused a sign-in the app itself asked for, so
 * the incident it recorded is treated as an internal fault (alert only), not
 * an attack. Best effort: logged, never thrown — the visitor already gets the
 * refusal's own message.
 */
export async function reportAppRefusal(input: LoginTarget): Promise<void> {
  try {
    const { error } = await gateClient().rpc("report_app_refusal", {
      p_secret: loginPassSecret(),
      p_email: input.email ?? NULL,
      p_auth_code: input.authCode ?? NULL,
    });
    if (error) {
      throw error;
    }
  } catch (error) {
    console.error("login gate: report_app_refusal failed", error);
  }
}

/**
 * The code (or link) a pass was just deposited for failed: the pass dies with
 * it, so the right code typed straight into Supabase within the pass's 60
 * seconds — from another network, which the gate cannot tell from the app —
 * finds none. Only the passes deposited from this visitor's IP go. Best
 * effort: logged, never thrown — the visitor already gets the failure's own
 * message.
 */
export async function revokeLoginPass(input: LoginTarget): Promise<void> {
  try {
    const origin = clientOrigin(await headers());
    const { error } = await gateClient().rpc("revoke_login_pass", {
      p_secret: loginPassSecret(),
      p_email: input.email ?? NULL,
      p_auth_code: input.authCode ?? NULL,
      p_ip: origin.ip ?? NULL,
    });
    if (error) {
      throw error;
    }
  } catch (error) {
    console.error("login gate: revoke_login_pass failed", error);
  }
}

const BLOCK_CACHE_MS = 60_000;
/** Past this many entries, expired ones are swept before adding another. */
const BLOCK_CACHE_SWEEP_AT = 1000;
const blockCache = new Map<string, { blocked: boolean; until: number }>();

/**
 * Is this IP blocked? Asked on every page, so each answer is remembered 60
 * seconds per IP (in this server instance's memory): a new block takes up to
 * a minute to reach the pages, while the hook refuses its sign-ins at once.
 * No IP (local dev, no proxy headers) is never blocked. Fails open on a
 * database error, uncached: a glitch must not turn every friend away, and the
 * hook still stands behind it.
 */
export async function isIpBlocked(ip: string | null): Promise<boolean> {
  if (!ip) {
    return false;
  }

  const now = Date.now();
  const cached = blockCache.get(ip);
  if (cached && cached.until > now) {
    return cached.blocked;
  }

  try {
    const { data, error } = await gateClient().rpc("is_ip_blocked_for_server", {
      p_secret: loginPassSecret(),
      p_ip: ip,
    });
    if (error) {
      throw error;
    }

    if (blockCache.size >= BLOCK_CACHE_SWEEP_AT) {
      for (const [key, entry] of blockCache) {
        if (entry.until <= now) {
          blockCache.delete(key);
        }
      }
      // Still full of live entries (a flood of distinct IPs): start over
      // rather than grow without bound.
      if (blockCache.size >= BLOCK_CACHE_SWEEP_AT) {
        blockCache.clear();
      }
    }
    blockCache.set(ip, { blocked: data === true, until: now + BLOCK_CACHE_MS });

    return data === true;
  } catch (error) {
    console.error("login gate: is_ip_blocked_for_server failed", error);

    return false;
  }
}
