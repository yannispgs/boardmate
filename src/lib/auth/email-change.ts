"use server";

import { EMAIL_RE } from "@/lib/auth/email";
import { accessTokenClaims, hasFreshOtpProof } from "@/lib/auth/otp-proof";
import { authRateLimitError } from "@/lib/auth/rate-limit";
import {
  AccountItemNotFoundError,
  CurrentSessionError,
} from "@/lib/domain/account";
import { createAccountRepository } from "@/lib/supabase/repositories/account";
import { createClient } from "@/lib/supabase/server";

/**
 * State of the « change my address » form on « Mon compte ». `old`: a code was
 * sent to the current address; `new`: one was sent to the new address.
 */
export interface EmailChangeState {
  step: "idle" | "old" | "new" | "done";
  newEmail?: string;
  error?: string;
}

type Supabase = Awaited<ReturnType<typeof createClient>>;

const INVALID_CODE = "Code invalide ou expiré. Vérifie l'e-mail reçu.";

function textField(formData: FormData, name: string): string {
  const value = formData.get(name);

  return typeof value === "string" ? value : "";
}

/** A code of 6–10 digits (6 locally, 8 hosted), or "" when it is not one. */
function codeField(formData: FormData): string {
  const code = textField(formData, "code").replace(/\D/g, "");

  return code.length >= 6 && code.length <= 10 ? code : "";
}

/**
 * Step 1: proves control of the CURRENT address. The auth server finishes an
 * email change on the first valid code it gets, so the new-address code alone
 * must never be enough — a code to the current address comes first. Also
 * serves « Renvoyer le code » at step `old`.
 */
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
  const currentEmail = user?.email;

  if (!currentEmail) {
    return { step: "idle", error: "Confirme d'abord ton adresse actuelle." };
  }
  if (currentEmail.toLowerCase() === email) {
    return { step: "idle", error: "C'est déjà ton adresse." };
  }

  const rateLimited = await authRateLimitError();
  if (rateLimited) {
    return { step: "idle", error: rateLimited };
  }

  const { error } = await supabase.auth.signInWithOtp({
    email: currentEmail,
    options: { shouldCreateUser: false },
  });

  if (error) {
    return {
      step: "idle",
      error: "Envoi impossible pour le moment. Réessaie dans un instant.",
    };
  }

  return { step: "old", newEmail: email };
}

/**
 * Best effort: a verified code opens a new session, so the one it replaced
 * would otherwise linger until its token expires. Uses the SAME client that
 * verified the code, which carries the new session (the browser singleton of
 * `getAccountRepository` has none here).
 */
async function revokeReplacedSession(
  supabase: Supabase,
  oldSessionId: string | undefined,
  newSession: { access_token: string } | null,
): Promise<void> {
  const newSessionId = newSession
    ? accessTokenClaims(newSession.access_token).session_id
    : undefined;

  if (!oldSessionId || oldSessionId === newSessionId) {
    return;
  }

  try {
    await createAccountRepository(supabase).revokeSession(oldSessionId);
  } catch (error) {
    // Expected outcomes are not worth blocking the change over; anything else
    // (an RPC that failed outright) is logged, not swallowed.
    if (
      !(
        error instanceof CurrentSessionError ||
        error instanceof AccountItemNotFoundError
      )
    ) {
      console.error("account: revoke replaced session failed", error);
    }
  }
}

/**
 * Step 2: the code received on the current address opens a fresh session
 * (the proof), the replaced one is revoked, then the new address is mailed.
 */
export async function confirmOldEmail(
  prev: EmailChangeState,
  formData: FormData,
): Promise<EmailChangeState> {
  const token = codeField(formData);
  const newEmail = prev.newEmail;

  if (!token || !newEmail) {
    return { ...prev, step: "old", error: INVALID_CODE };
  }

  const rateLimited = await authRateLimitError();
  if (rateLimited) {
    return { ...prev, step: "old", error: rateLimited };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const oldSessionId = session
    ? accessTokenClaims(session.access_token).session_id
    : undefined;

  if (!user?.email) {
    return { ...prev, step: "old", error: INVALID_CODE };
  }

  const { data, error } = await supabase.auth.verifyOtp({
    email: user.email,
    token,
    type: "email",
  });

  // A code for another account must not move this one's address.
  if (error || data.user?.id !== user.id) {
    return { ...prev, step: "old", error: INVALID_CODE };
  }

  await revokeReplacedSession(supabase, oldSessionId, data.session);

  // confirmOldEmail already counted this attempt against the rate limit.
  return requestNewAddress(
    supabase,
    newEmail,
    data.session?.access_token,
    false,
  );
}

/**
 * Mails a code to the new address, only on proof of a fresh e-mail-code login
 * (`amr`) — the gate that keeps a borrowed session from changing the address.
 */
async function requestNewAddress(
  supabase: Supabase,
  newEmail: string,
  verifiedAccessToken?: string,
  checkRateLimit = true,
): Promise<EmailChangeState> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  // Right after `verifyOtp` the token comes straight from its result rather
  // than from the cookie store, which this request may not mirror yet.
  const accessToken =
    verifiedAccessToken ??
    (await supabase.auth.getSession()).data.session?.access_token;
  const claims = accessToken ? accessTokenClaims(accessToken) : {};

  if (!user || !hasFreshOtpProof(claims, Date.now())) {
    return { step: "idle", error: "Confirme d'abord ton adresse actuelle." };
  }

  const rateLimited = checkRateLimit ? await authRateLimitError() : null;
  if (rateLimited) {
    return { step: "new", newEmail, error: rateLimited };
  }

  const { error } = await supabase.auth.updateUser({ email: newEmail });

  if (error) {
    return {
      step: "idle",
      error:
        error.code === "email_exists"
          ? "Cette adresse est déjà utilisée."
          : "Envoi impossible pour le moment. Réessaie dans un instant.",
    };
  }

  return { step: "new", newEmail };
}

/** « Renvoyer le code » at step `new`. */
export async function resendNewCode(
  prev: EmailChangeState,
): Promise<EmailChangeState> {
  if (!prev.newEmail) {
    return { step: "idle", error: "Adresse e-mail invalide." };
  }

  return requestNewAddress(await createClient(), prev.newEmail);
}

/** Step 3: the code received on the new address finishes the change. */
export async function confirmNewEmail(
  prev: EmailChangeState,
  formData: FormData,
): Promise<EmailChangeState> {
  const token = codeField(formData);
  const newEmail = prev.newEmail;

  if (!token || !newEmail) {
    return { ...prev, step: "new", error: INVALID_CODE };
  }

  const rateLimited = await authRateLimitError();
  if (rateLimited) {
    return { ...prev, step: "new", error: rateLimited };
  }

  const supabase = await createClient();
  const {
    data: { session: before },
  } = await supabase.auth.getSession();
  const oldSessionId = before
    ? accessTokenClaims(before.access_token).session_id
    : undefined;
  const { data, error } = await supabase.auth.verifyOtp({
    email: newEmail,
    token,
    type: "email_change",
  });

  if (error) {
    return { ...prev, step: "new", error: INVALID_CODE };
  }

  await revokeReplacedSession(supabase, oldSessionId, data.session);

  const {
    data: { user },
  } = await supabase.auth.getUser();

  return user?.email === newEmail
    ? { step: "done", newEmail }
    : { ...prev, step: "new", error: INVALID_CODE };
}
