"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { EMAIL_RE } from "@/lib/auth/email";
import { settleFailedSignIn } from "@/lib/auth/failed-sign-in";
import { depositLoginPass } from "@/lib/auth/login-pass";
import { safeNextPath } from "@/lib/auth/next-path";
import { isAddressPause, isUnknownAddress } from "@/lib/auth/otp-error";
import { authRateLimitError } from "@/lib/auth/rate-limit";
import { createClient } from "@/lib/supabase/server";

/** Result of requesting a login code, surfaced back to the login form. */
export interface SignInState {
  error?: string;
  sent?: boolean;
  /** Echoed back so step 2 knows which address to verify. */
  email?: string;
}

/** Result of verifying a login code. */
export interface VerifyState {
  error?: string;
}

/**
 * Any origin of ours to read `next` against. Only the path survives
 * {@link safeNextPath}, so which host this names does not matter — what
 * matters is that `next` resolves to the same one, i.e. names no other site.
 */
const SITE = "https://boardmate.invalid";

/** A sign-in the server could not prepare (the login pass, see verifyCode). */
const UNAVAILABLE =
  "Connexion impossible pour le moment. Réessaie dans un instant.";

/**
 * The text value of a form field. `FormData.get` can also return a `File` (any
 * client can post one under any name); anything but a string is treated as
 * absent rather than stringified into "[object File]".
 */
function textField(formData: FormData, name: string): string {
  const value = formData.get(name);

  return typeof value === "string" ? value : "";
}

/**
 * Sends a 6-digit login code by email (Supabase email OTP). This is the same
 * OTP that backs magic links — we just verify the code in-app instead of
 * following a link, which is friendlier and avoids cross-domain redirect
 * configuration.
 *
 * It only ever mails an address that already has an account, and answers the
 * same thing either way — the comments below say why: an unknown address, a
 * known one just mailed and a known one still in its pause between two mails
 * all get the same `{ sent: true, email }`.
 */
export async function signInWithEmail(
  _prev: SignInState,
  formData: FormData,
): Promise<SignInState> {
  const email = textField(formData, "email").trim().toLowerCase();

  if (!EMAIL_RE.test(email)) {
    return { error: "Renseigne une adresse e-mail valide." };
  }

  const rateLimited = await authRateLimitError();
  if (rateLimited) {
    return { error: rateLimited, email };
  }

  const supabase = await createClient();
  // The mail also carries a link: it must land on the route that exchanges
  // its code for a session (and deposits the pass for it), not on the home
  // page. The `Origin` of a Server Action POST is checked by Next.js against
  // the host; without one, Supabase falls back to its Site URL.
  const origin = (await headers()).get("origin");
  // `shouldCreateUser: false` — without it, a code request *creates* the
  // account it is for: anybody could fill `auth.users` from the login form,
  // one POST at a time, and the accounts screen would list every one of them.
  // Who may sign in is decided in the database, never from this page.
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      shouldCreateUser: false,
      ...(origin ? { emailRedirectTo: `${origin}/auth/callback` } : {}),
    },
  });

  // The pause between two mails to one address (`max_frequency`) is no
  // failure: the previous code is still valid, and the code screen says so.
  // It is also what a KNOWN address answers while paused, which an unknown
  // one never does: showing it as a refusal would tell who has an account.
  // The global cap on mails shares its error code but not its message, and
  // stays a failure — as does any wording we do not know. See `isAddressPause`.
  if (error && !isUnknownAddress(error) && !isAddressPause(error)) {
    // No address in the log: it says what broke, not who asked.
    console.error("signInWithEmail: code request failed", {
      code: error.code,
      status: error.status,
      message: error.message,
    });

    return {
      error: "Envoi impossible pour le moment. Réessaie dans un instant.",
      email,
    };
  }

  // An address nobody authorised gets the same screen as one that was: it is
  // simply a screen where no code will ever arrive. See `isUnknownAddress`.
  return { sent: true, email };
}

/**
 * Verifies the emailed code and establishes the session (cookies are set by the
 * server client), then goes on to the page the visitor was turned away from
 * (`next`, kept only if it is one of ours — see {@link safeNextPath}), or home.
 */
export async function verifyCode(
  _prev: VerifyState,
  formData: FormData,
): Promise<VerifyState> {
  const email = textField(formData, "email").trim().toLowerCase();
  const token = textField(formData, "token").replace(/\D/g, "");

  if (!EMAIL_RE.test(email)) {
    return { error: "Adresse e-mail manquante. Recommence." };
  }
  // Supabase OTP length is configurable (6–10 digits); don't hard-code it —
  // just sanity-check the range and let verifyOtp be the real validator.
  if (token.length < 6 || token.length > 10) {
    return { error: "Code invalide. Vérifie l'e-mail reçu." };
  }

  const rateLimited = await authRateLimitError();
  if (rateLimited) {
    return { error: rateLimited };
  }

  // The login gate lets the session through only with a pass deposited just
  // before. A blocked IP gets none, and is not even let try the code.
  let pass: Awaited<ReturnType<typeof depositLoginPass>>;
  try {
    pass = await depositLoginPass({ via: "otp", email });
  } catch (error) {
    // The gate would refuse the session: say so plainly, without trying.
    console.error("verifyCode: login pass not deposited", error);

    return { error: UNAVAILABLE };
  }
  // redirect() throws NEXT_REDIRECT — kept outside the try/catch above.
  if (pass === "blocked_ip") {
    redirect("/acces-bloque");
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({
    email,
    token,
    type: "email",
  });

  if (error) {
    await settleFailedSignIn({ email }, error);

    return { error: "Code invalide ou expiré. Redemande un code." };
  }

  // redirect() throws NEXT_REDIRECT — must stay outside any try/catch.
  redirect(safeNextPath(textField(formData, "next") || null, SITE));
}

/**
 * Signs this device out and returns to the login page. Only this session:
 * the other devices stay signed in (Mon compte closes them on purpose).
 */
export async function signOut(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" });
  redirect("/login");
}
