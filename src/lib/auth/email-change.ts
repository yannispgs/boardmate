"use server";

import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { EMAIL_RE } from "@/lib/auth/email";
import { settleFailedSignIn } from "@/lib/auth/failed-sign-in";
import { depositLoginPass, revokeLoginPass } from "@/lib/auth/login-pass";
import { addressPauseSeconds, logFields } from "@/lib/auth/otp-error";
import { authRateLimitError } from "@/lib/auth/rate-limit";
import { formatRetryDelay } from "@/lib/auth/retry-delay";
import { requirePublicEnv } from "@/lib/env";
import type { Database } from "@/lib/supabase/database.types";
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

/**
 * Asks Supabase to mail both codes; the error to show, or null once sent.
 *
 * `pending` says the change to this very address is already under way (the
 * account's `new_email`), so that a request refused for the pause between two
 * mails still leaves its earlier codes valid: they are the ones to enter, and
 * the answer is as good as a send. Without it, the pause is an error telling
 * how long is left.
 */
async function requestCodes(
  supabase: Supabase,
  newEmail: string,
  pending = false,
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
    return pending
      ? null
      : `Patiente ${formatRetryDelay(left)} avant de redemander des codes.`;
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
    (await authRateLimitError()) ??
    // `new_email` is the address of the change under way, if any: a refusal
    // for the pause then leaves the codes already mailed for it valid, and
    // they are what the screen is for (a page reloaded since has lost it).
    (await requestCodes(
      supabase,
      email,
      user?.new_email?.toLowerCase() === email,
    ));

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
  // Either code may be the one that completes the change and opens a new
  // session, which the login gate lets through only with a pass: one is
  // deposited before each, for the account as it stands (its current
  // address). A pass the first code did not use is revoked below.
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

  const verifier = await verifierClient();
  const { data, error } = await verifier.auth.verifyOtp({
    email: which === "old" ? currentEmail : newEmail,
    token,
    type: "email_change",
  });

  if (error) {
    await settleFailedSignIn({ email: currentEmail }, error);

    return { ...stay, error: INVALID_CODE };
  }

  if (data.session) {
    await closeOpenedSession(verifier, data.session);
  } else {
    // Accepted without a session (the first of the two codes): nothing will
    // use the pass, which would stay alive its 60 seconds for anyone with a
    // code. Same end as a failed code's.
    await revokeLoginPass({ email: currentEmail });
  }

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
