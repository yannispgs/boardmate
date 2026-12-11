"use server";

import { EMAIL_RE } from "@/lib/auth/email";
import { authRateLimitError } from "@/lib/auth/rate-limit";
import { createClient } from "@/lib/supabase/server";

/** State of the « change my address » form on « Mon compte ». */
export interface EmailChangeState {
  step: "idle" | "codes" | "done";
  newEmail?: string;
  error?: string;
  /** The code received on the old address was accepted. */
  confirmedOld?: boolean;
  /** The code received on the new address was accepted. */
  confirmedNew?: boolean;
}

function textField(formData: FormData, name: string): string {
  const value = formData.get(name);

  return typeof value === "string" ? value : "";
}

/**
 * Asks Supabase to change the account address. With `double_confirm_changes`
 * it mails a code to each address; the change only happens once both are
 * entered. Also serves « Renvoyer les codes ».
 */
export async function requestEmailChange(
  prev: EmailChangeState,
  formData: FormData,
): Promise<EmailChangeState> {
  const email = textField(formData, "email").trim().toLowerCase();

  if (!EMAIL_RE.test(email)) {
    return { ...prev, step: "idle", error: "Adresse e-mail invalide." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (user?.email?.toLowerCase() === email) {
    return { step: "idle", error: "C'est déjà ton adresse." };
  }

  const rateLimited = await authRateLimitError();
  if (rateLimited) {
    return { ...prev, error: rateLimited };
  }

  const { error } = await supabase.auth.updateUser({ email });

  if (error) {
    return {
      step: "idle",
      error:
        error.code === "email_exists"
          ? "Cette adresse est déjà utilisée."
          : "Envoi impossible pour le moment. Réessaie dans un instant.",
    };
  }

  return { step: "codes", newEmail: email };
}

/**
 * Checks one of the two codes, then reads the address back: `done` only if the
 * account really carries the new one.
 */
export async function confirmEmailCode(
  prev: EmailChangeState,
  formData: FormData,
): Promise<EmailChangeState> {
  const which = textField(formData, "which") === "old" ? "old" : "new";
  // Codes have no fixed length (6 locally, 8 hosted): range-check only.
  const token = textField(formData, "code").replace(/\D/g, "");
  const invalid = "Code invalide ou expiré. Vérifie l'e-mail reçu.";

  if (!prev.newEmail || token.length < 6 || token.length > 10) {
    return { ...prev, error: invalid };
  }

  const rateLimited = await authRateLimitError();
  if (rateLimited) {
    return { ...prev, error: rateLimited };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const currentEmail = user?.email;

  if (!currentEmail) {
    return { ...prev, error: invalid };
  }

  const { error } = await supabase.auth.verifyOtp({
    email: which === "old" ? currentEmail : prev.newEmail,
    token,
    type: "email_change",
  });

  if (error) {
    return { ...prev, error: invalid };
  }

  // Ask the server rather than count codes: whether one code or both finish the
  // change is the auth server's setting (the local stack completes it on the
  // first code), and a lone code must never report success by itself.
  const {
    data: { user: updated },
  } = await supabase.auth.getUser();

  if (updated?.email === prev.newEmail) {
    return { step: "done" };
  }

  return {
    step: "codes",
    newEmail: prev.newEmail,
    confirmedOld: prev.confirmedOld || which === "old",
    confirmedNew: prev.confirmedNew || which === "new",
  };
}
