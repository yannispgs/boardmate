"use server";

import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { EMAIL_RE } from "@/lib/auth/email";
import {
  type PendingEmailChange,
  provenChange,
  signOldAddressProof,
} from "@/lib/auth/email-change-proof";
import {
  type AuthFailure,
  isAddressChangeRefusal,
} from "@/lib/auth/gate-refusal";
import {
  depositLoginPass,
  reportAppRefusal,
  retireCurrentAddressCode,
  revokeLoginPass,
} from "@/lib/auth/login-pass";
import { addressPauseSeconds, logFields } from "@/lib/auth/otp-error";
import { authRateLimitError } from "@/lib/auth/rate-limit";
import { formatRetryDelay } from "@/lib/auth/retry-delay";
import { requirePublicEnv } from "@/lib/env";
import type { Database } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";

/**
 * State of the « change my address » form on « Mon compte ». At `codes`, a
 * code went to the current address and another to the new one; the address
 * moves once BOTH are verified, the current address's first.
 */
export interface EmailChangeState {
  step: "idle" | "codes" | "done";
  newEmail?: string;
  /**
   * The server's signed word that the current address's code was proven
   * (`email-change-proof.ts`): only the new address's is still asked for.
   * Lives in this state only, never in a URL nor in any storage.
   */
  oldProof?: string;
  error?: string;
}

type Supabase = Awaited<ReturnType<typeof createClient>>;

const INVALID_OLD =
  "Code de ton adresse actuelle invalide ou expiré. Vérifie l'e-mail reçu.";
const INVALID_NEW =
  "Code de ta nouvelle adresse invalide ou expiré. Vérifie l'e-mail reçu.";
const STALE_CODES =
  "Ces codes ne sont plus valables. Renvoie les codes pour recommencer.";
const UNAVAILABLE =
  "Vérification impossible pour le moment. Réessaie dans un instant.";

function textField(formData: FormData, name: string): string {
  const value = formData.get(name);

  return typeof value === "string" ? value : "";
}

/** A code of 6–10 digits (6 locally, 8 hosted), or "" when it is not one. */
function codeField(formData: FormData, name: string): string {
  const code = textField(formData, name).replace(/\D/g, "");

  return code.length >= 6 && code.length <= 10 ? code : "";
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

  // GoTrue's own per-user pause between two mails (`max_frequency`). The
  // global cap on mails has the same code: only the message tells them apart.
  // The user is signed in and asking for their own change: saying how long
  // is left reveals nothing.
  const left = addressPauseSeconds(error);
  if (left !== null) {
    return `Patiente ${formatRetryDelay(left)} avant de redemander des codes.`;
  }

  console.error("account: email change codes not sent", logFields(error));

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
 * « Renvoyer les codes »: new codes for both addresses, so a proof already
 * made no longer counts. A failure stays at `codes` with its error and keeps
 * the proof, since no new code was issued.
 */
export async function resendCodes(
  prev: EmailChangeState,
): Promise<EmailChangeState> {
  const newEmail = prev.newEmail ?? "";
  const error =
    (await authRateLimitError()) ??
    (await requestCodes(await createClient(), newEmail));

  return error
    ? { ...prev, step: "codes", error }
    : { step: "codes", newEmail };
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

type Verifier = Awaited<ReturnType<typeof verifierClient>>;

/**
 * Closes the session the completing code opened (the visitor keeps theirs),
 * signed out with its own token: it never lived on any device, so it leaves
 * no « Appareil déconnecté » in the journal (the hook does not journal its
 * sign-in either; « Adresse modifiée » tells the story). Best effort: should
 * it fail, the session stays, listed as one more device, until signed out
 * from « Mon compte » or purged.
 */
async function closeOpenedSession(
  verifier: Verifier,
  opened: { access_token: string } | null,
): Promise<void> {
  if (!opened) {
    return;
  }

  const { error } = await verifier.auth.admin.signOut(
    opened.access_token,
    "local",
  );
  if (error) {
    console.error("account: close opened session failed", error);
  }
}

/** The signed-in account's pending change, as Supabase Auth holds it now. */
async function pendingChange(
  supabase: Supabase,
): Promise<PendingEmailChange | null> {
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user?.email || !user.new_email || !user.email_change_sent_at) {
    return null;
  }

  return {
    userId: user.id,
    oldEmail: user.email,
    newEmail: user.new_email,
    sentAt: user.email_change_sent_at,
  };
}

/**
 * Says to the database that a refusal was the app's own doing. The account is
 * named by its address: the one it had, then, when another tab completed the
 * change meanwhile, the one it has now.
 */
async function reportRefusedChange(
  supabase: Supabase,
  change: PendingEmailChange,
): Promise<void> {
  await reportAppRefusal({ email: change.oldEmail });

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error) {
    console.error(
      "account: address not read again after a refusal",
      logFields(error),
    );
  }
  if (user?.email && user.email !== change.oldEmail) {
    await reportAppRefusal({ email: user.email });
  }
}

/** What to show for a code that failed: `invalid`, unless it is an outage. */
function failureMessage(failure: AuthFailure, invalid: string): string {
  // No status, or 0: Supabase could not be reached.
  if (failure.status && failure.status < 500) {
    return invalid;
  }

  console.error("account: email change code not checked", logFields(failure));

  return UNAVAILABLE;
}

/**
 * Verifies the current address's code, against the address the server read.
 * Returns the error to show, or null once proven.
 */
async function proveOldAddress(
  supabase: Supabase,
  change: PendingEmailChange,
  token: string,
): Promise<string | null> {
  const verifier = await verifierClient();
  const { error } = await verifier.auth.verifyOtp({
    email: change.oldEmail,
    token,
    type: "email_change",
  });

  if (!error) {
    return null;
  }

  // The two codes are verified together, by one submission: when another one (a
  // second tab, a double click) is under way, the change starts over.
  if (isAddressChangeRefusal(error)) {
    await reportRefusedChange(supabase, change);

    return STALE_CODES;
  }

  return failureMessage(error, INVALID_OLD);
}

/**
 * Retires the current address's code, now verified, then deposits the pass that
 * lets the address change to the new one, for the send that was proven. False
 * when either could not be done; a blocked IP gets the « Accès bloqué » page, as
 * when signing in.
 */
async function passDeposited(change: PendingEmailChange): Promise<boolean> {
  let pass: Awaited<ReturnType<typeof depositLoginPass>>;
  try {
    await retireCurrentAddressCode(change.oldEmail);
    pass = await depositLoginPass({
      via: "email_change",
      email: change.oldEmail,
      change,
    });
  } catch (error) {
    console.error("confirmEmailCodes: login pass not deposited", error);

    return false;
  }
  // redirect() throws NEXT_REDIRECT — kept outside the try/catch above.
  if (pass === "blocked_ip") {
    redirect("/acces-bloque");
  }

  return true;
}

/**
 * Checks the new address's code, the current one being proven: the change
 * completes. Returns the error to show, or null once the address has moved.
 */
async function completeChange(
  supabase: Supabase,
  change: PendingEmailChange,
  token: string,
): Promise<string | null> {
  const verifier = await verifierClient();
  const { data, error } = await verifier.auth.verifyOtp({
    email: change.newEmail,
    token,
    type: "email_change",
  });
  const {
    data: { user: after },
  } = await supabase.auth.getUser();
  // The address the account has now: the same form sent twice at once may have
  // moved it already.
  const email = after?.email ?? change.oldEmail;

  if (data.session) {
    await closeOpenedSession(verifier, data.session);
  } else {
    // No session opened, whatever the reason: nothing will use the pass.
    await revokeLoginPass({ email });
  }
  const refused = error !== null && isAddressChangeRefusal(error);
  if (refused) {
    await reportRefusedChange(supabase, change);
  }

  // Judged on the address itself, whatever Supabase answered.
  if (email === change.newEmail) {
    return null;
  }

  // Refused, or accepted without moving the address: only new codes help.
  return error && !refused ? failureMessage(error, INVALID_NEW) : STALE_CODES;
}

/**
 * « Valider »: the address changes once both codes are verified together. The
 * current address's comes first, each code proves its own address, and the pass
 * is deposited in between. Once the first is proven, a failure further on keeps
 * that proof: only the new address's code is asked for again, unless both codes
 * have to be sent anew.
 */
export async function confirmEmailCodes(
  prev: EmailChangeState,
  formData: FormData,
): Promise<EmailChangeState> {
  const newEmail = prev.newEmail ?? "";
  const stay = (error: string, oldProof?: string): EmailChangeState => ({
    step: "codes",
    newEmail,
    ...(oldProof ? { oldProof } : {}),
    error,
  });
  const oldCode = codeField(formData, "oldCode");
  const newCode = codeField(formData, "newCode");

  // Both read before either is used: a typo never costs the other code.
  if (!oldCode && !prev.oldProof) {
    return stay(INVALID_OLD);
  }
  if (!newCode) {
    return stay(INVALID_NEW, prev.oldProof);
  }

  const rateLimited = await authRateLimitError();
  if (rateLimited) {
    return stay(rateLimited, prev.oldProof);
  }

  const supabase = await createClient();
  // Read once, before any code is verified.
  const current = await pendingChange(supabase);
  if (current?.newEmail !== newEmail) {
    return stay(STALE_CODES);
  }

  let proof: string;
  let proven: PendingEmailChange | null;
  try {
    proof = signOldAddressProof(current);
    proven = provenChange(prev.oldProof, current);
  } catch (error) {
    console.error("confirmEmailCodes: proof not signed", error);

    return stay(UNAVAILABLE);
  }

  if (!proven) {
    const error = oldCode
      ? await proveOldAddress(supabase, current, oldCode)
      : STALE_CODES;
    if (error) {
      return stay(error);
    }
  }

  const change = proven ?? current;
  if (!(await passDeposited(change))) {
    return stay(UNAVAILABLE, proof);
  }

  const error = await completeChange(supabase, change, newCode);

  if (!error) {
    return { step: "done", newEmail };
  }

  return stay(error, error === STALE_CODES ? undefined : proof);
}
