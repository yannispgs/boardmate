"use server";

import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { EMAIL_RE } from "@/lib/auth/email";
import { settleFailedSignIn } from "@/lib/auth/failed-sign-in";
import { depositLoginPass } from "@/lib/auth/login-pass";
import { authRateLimitError } from "@/lib/auth/rate-limit";
import {
  AccountItemNotFoundError,
  CurrentSessionError,
} from "@/lib/domain/account";
import { requirePublicEnv } from "@/lib/env";
import type { Database } from "@/lib/supabase/database.types";
import { createAccountRepository } from "@/lib/supabase/repositories/account";
import { createClient } from "@/lib/supabase/server";

/**
 * State of the « change my address » form on « Mon compte ». At `codes`, a
 * code went to the current address and another to the new one; Supabase Auth
 * moves the address once BOTH are verified, in either order.
 */
export interface EmailChangeState {
  step: "idle" | "codes" | "done";
  newEmail?: string;
  confirmedOld?: boolean;
  confirmedNew?: boolean;
  error?: string;
}

type Supabase = Awaited<ReturnType<typeof createClient>>;

const INVALID_CODE = "Code invalide ou expiré. Vérifie l'e-mail reçu.";
const UNAVAILABLE =
  "Vérification impossible pour le moment. Réessaie dans un instant.";

function textField(formData: FormData, name: string): string {
  const value = formData.get(name);

  return typeof value === "string" ? value : "";
}

/** A code of 6–10 digits (6 locally, 8 hosted), or "" when it is not one. */
function codeField(formData: FormData): string {
  const code = textField(formData, "code").replace(/\D/g, "");

  return code.length >= 6 && code.length <= 10 ? code : "";
}

/** `session_id` claim of an access token already vetted by `getUser()`. */
function sessionIdOf(accessToken: string | undefined): string | undefined {
  const payload = accessToken?.split(".")[1] ?? "";

  try {
    return JSON.parse(Buffer.from(payload, "base64url").toString("utf8"))
      .session_id;
  } catch {
    return undefined;
  }
}

/** Asks Supabase to mail both codes; the error to show, or null once sent. */
async function requestCodes(
  supabase: Supabase,
  newEmail: string,
): Promise<string | null> {
  const { error } = await supabase.auth.updateUser({ email: newEmail });

  if (!error) {
    return null;
  }

  if (error.code === "email_exists") {
    return "Cette adresse est déjà utilisée.";
  }

  // GoTrue's own per-user pause between two mails (`smtp_max_frequency`).
  if (error.code === "over_email_send_rate_limit") {
    return "Patiente une minute avant de redemander des codes.";
  }

  return "Envoi impossible pour le moment. Réessaie dans un instant.";
}

/** « Envoyer les codes »: one code to the current address, one to the new. */
export async function startEmailChange(
  _prev: EmailChangeState,
  formData: FormData,
): Promise<EmailChangeState> {
  const email = textField(formData, "email").trim().toLowerCase();

  if (!EMAIL_RE.test(email)) {
    return { step: "idle", error: "Adresse e-mail invalide." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (user?.email?.toLowerCase() === email) {
    return { step: "idle", error: "C'est déjà ton adresse." };
  }

  const error =
    (await authRateLimitError()) ?? (await requestCodes(supabase, email));

  return error ? { step: "idle", error } : { step: "codes", newEmail: email };
}

/**
 * « Renvoyer les codes »: new codes for both addresses, so neither earlier
 * confirmation counts any more. A failure stays at `codes` with its error and
 * keeps the flags, since no new code was issued.
 */
export async function resendCodes(
  prev: EmailChangeState,
): Promise<EmailChangeState> {
  const newEmail = prev.newEmail ?? "";
  const error =
    (await authRateLimitError()) ??
    (await requestCodes(await createClient(), newEmail));

  if (error) {
    // Nothing was sent: the earlier codes, and their confirmations, still hold.
    return {
      step: "codes",
      newEmail,
      confirmedOld: prev.confirmedOld ?? false,
      confirmedNew: prev.confirmedNew ?? false,
      error,
    };
  }

  return { step: "codes", newEmail, confirmedOld: false, confirmedNew: false };
}

/**
 * The client that verifies a code: bare, without the visitor's session, so
 * the session the completing code opens is never handed to the browser. The
 * browser keeps the session it has; a request it sent just before (a link
 * prefetch) must not find that session revoked, nor bring it back once
 * replaced. The browser's user agent is passed on, as GoTrue records it.
 */
async function verifierClient() {
  const { supabaseUrl, supabaseAnonKey } = requirePublicEnv();
  const userAgent = (await headers()).get("user-agent");

  return createSupabaseClient<Database>(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    ...(userAgent ? { global: { headers: { "User-Agent": userAgent } } } : {}),
  });
}

/**
 * Best effort: closes the session the completing code opened (the visitor
 * keeps theirs), so it does not linger until its token expires. Revoked
 * through the visitor's own session, which journals it like any device
 * signed out from « Mon compte ».
 */
async function closeOpenedSession(
  supabase: Supabase,
  currentSessionId: string | undefined,
  opened: { access_token: string } | null,
): Promise<void> {
  const openedId = sessionIdOf(opened?.access_token);

  if (!openedId || openedId === currentSessionId) {
    return;
  }

  try {
    await createAccountRepository(supabase).revokeSession(openedId);
  } catch (error) {
    // Expected outcomes are not worth blocking the change over; anything else
    // (an RPC that failed outright) is logged, not swallowed.
    if (
      !(
        error instanceof CurrentSessionError ||
        error instanceof AccountItemNotFoundError
      )
    ) {
      console.error("account: close opened session failed", error);
    }
  }
}

/**
 * « Valider » next to one of the two code fields (`which`: `old` or `new`).
 * The first valid code only sets its flag; the second makes Supabase move the
 * address, which ends the change.
 */
export async function confirmEmailCode(
  prev: EmailChangeState,
  formData: FormData,
): Promise<EmailChangeState> {
  const which = textField(formData, "which") === "old" ? "old" : "new";
  const token = codeField(formData);
  const newEmail = prev.newEmail ?? "";
  const stay: EmailChangeState = {
    step: "codes",
    newEmail,
    confirmedOld: prev.confirmedOld ?? false,
    confirmedNew: prev.confirmedNew ?? false,
  };

  if (!token || !newEmail) {
    return { ...stay, error: INVALID_CODE };
  }

  const rateLimited = await authRateLimitError();
  if (rateLimited) {
    return { ...stay, error: rateLimited };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  // Either code may be the one that completes the change and opens a new
  // session, which the login gate lets through only with a pass: one is
  // deposited before each, for the account as it stands (its current
  // address). A pass the first code did not use simply expires.
  const currentEmail = user?.email ?? "";
  let pass: Awaited<ReturnType<typeof depositLoginPass>> | null = null;
  if (currentEmail) {
    try {
      pass = await depositLoginPass({
        via: "email_change",
        email: currentEmail,
      });
    } catch (error) {
      console.error("confirmEmailCode: login pass not deposited", error);

      return { ...stay, error: UNAVAILABLE };
    }
  }
  // A blocked IP gets the « Accès bloqué » page, as when signing in: the
  // change is not even let try the code. redirect() throws NEXT_REDIRECT —
  // kept outside the try/catch above.
  if (pass === "blocked_ip") {
    redirect("/acces-bloque");
  }

  const { data, error } = await (await verifierClient()).auth.verifyOtp({
    email: which === "old" ? currentEmail : newEmail,
    token,
    type: "email_change",
  });

  if (error) {
    await settleFailedSignIn({ email: currentEmail }, error);

    return { ...stay, error: INVALID_CODE };
  }

  await closeOpenedSession(
    supabase,
    sessionIdOf(session?.access_token),
    data.session,
  );

  const {
    data: { user: after },
  } = await supabase.auth.getUser();

  // Judged against the address before this verification, not only against
  // the client-supplied `newEmail`: the address must really have moved.
  if (after?.email !== user?.email && after?.email === newEmail) {
    return { step: "done", newEmail };
  }

  return which === "old"
    ? { ...stay, confirmedOld: true }
    : { ...stay, confirmedNew: true };
}
