"use client";

import { useActionState, useState } from "react";

import { ErrorText } from "@/components/ErrorText";
import { fieldClass } from "@/components/ui";
import {
  confirmNewEmail,
  confirmOldEmail,
  type EmailChangeState,
  resendNewCode,
  startEmailChange,
} from "@/lib/auth/email-change";

const IDLE: EmailChangeState = { step: "idle" };

const primaryClass =
  "rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:opacity-60";
const secondaryClass =
  "rounded-lg border border-black/15 px-4 py-2 text-sm transition hover:bg-black/5 dark:border-white/15 dark:hover:bg-white/5";

/**
 * One form, one reducer: the button pressed says what is asked (`intent`),
 * the step the state is at says which server action answers it.
 */
async function reduce(
  prev: EmailChangeState,
  formData: FormData,
): Promise<EmailChangeState> {
  const intent = formData.get("intent");

  if (intent === "cancel") {
    return IDLE;
  }

  if (prev.step === "old") {
    if (intent === "resend") {
      const again = new FormData();
      again.set("email", prev.newEmail ?? "");

      return startEmailChange(prev, again);
    }

    return confirmOldEmail(prev, formData);
  }

  if (prev.step === "new") {
    return intent === "resend"
      ? resendNewCode(prev)
      : confirmNewEmail(prev, formData);
  }

  return startEmailChange(prev, formData);
}

/** The address, and the two-code dance that changes it. */
export function EmailSection({
  email,
  onChanged,
}: Readonly<{ email: string; onChanged: () => void }>) {
  const [editing, setEditing] = useState(false);
  const [state, formAction, pending] = useActionState(
    async (prev: EmailChangeState, formData: FormData) => {
      const next = await reduce(prev, formData);
      setEditing(false);
      if (next.step === "done") {
        onChanged();
      }

      return next;
    },
    IDLE,
  );

  const shown = state.step === "done" ? (state.newEmail ?? email) : email;
  const asking = state.step === "old" || state.step === "new";

  return (
    <form
      action={formAction}
      className="flex flex-col gap-3 rounded-xl border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-zinc-900"
    >
      <span className="break-all font-medium">{shown}</span>

      {asking ? (
        <>
          <label className="flex flex-col gap-1 text-sm">
            {state.step === "old"
              ? "Code reçu sur ton adresse actuelle"
              : `Code reçu sur ${state.newEmail}`}
            <input
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              className={fieldClass}
            />
          </label>
          <ErrorText message={state.error} />
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={pending} className={primaryClass}>
              Valider
            </button>
            <button
              type="submit"
              name="intent"
              value="resend"
              formNoValidate
              disabled={pending}
              className={secondaryClass}
            >
              Renvoyer le code
            </button>
            <button
              type="submit"
              name="intent"
              value="cancel"
              formNoValidate
              className={secondaryClass}
            >
              Annuler
            </button>
          </div>
        </>
      ) : editing || state.error ? (
        <>
          <label className="flex flex-col gap-1 text-sm">
            Nouvelle adresse
            <input
              name="email"
              type="email"
              autoComplete="email"
              required
              className={fieldClass}
            />
          </label>
          <ErrorText message={state.error} />
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={pending} className={primaryClass}>
              Envoyer un code
            </button>
            <button
              type="submit"
              name="intent"
              value="cancel"
              formNoValidate
              className={secondaryClass}
            >
              Annuler
            </button>
          </div>
        </>
      ) : (
        <button
          type="button"
          onClick={() => setEditing(true)}
          className={`${secondaryClass} self-start`}
        >
          Changer
        </button>
      )}
    </form>
  );
}
