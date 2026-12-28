"use client";

import { useActionState, useState } from "react";

import { ErrorText } from "@/components/ErrorText";
import { cardClass, fieldClass } from "@/components/ui";
import {
  confirmEmailCodes,
  type EmailChangeState,
  resendCodes,
  startEmailChange,
} from "@/lib/auth/email-change";
import { codesAfter, NO_CODES } from "@/lib/auth/typed-codes";

const IDLE: EmailChangeState = { step: "idle" };

const primaryClass =
  "rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:opacity-60";
const secondaryClass =
  "rounded-lg border border-black/15 px-4 py-2 text-sm transition hover:bg-black/5 disabled:opacity-60 dark:border-white/15 dark:hover:bg-white/5";

/**
 * Which server action answers a submission: the button pressed (`intent`),
 * else « Valider » at the codes, else the new address.
 */
function reduce(
  prev: EmailChangeState,
  formData: FormData,
): Promise<EmailChangeState> | EmailChangeState {
  const intent = formData.get("intent");

  if (intent === "cancel") {
    return IDLE;
  }
  if (intent === "resend") {
    return resendCodes(prev);
  }
  if (prev.step === "codes") {
    return confirmEmailCodes(prev, formData);
  }

  return startEmailChange(prev, formData);
}

/** One of the two code fields. */
function CodeField({
  name,
  label,
  value,
  onChange,
}: Readonly<{
  name: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
}>) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span>{label}</span>
      <input
        name={name}
        inputMode="numeric"
        autoComplete="one-time-code"
        required
        value={value}
        onChange={event => onChange(event.target.value)}
        className={fieldClass}
      />
    </label>
  );
}

const OLD_LABEL = "Code reçu sur ton adresse actuelle";

/** The address, and the two-code dance that changes it. */
export function EmailSection({
  email,
  onChanged,
}: Readonly<{ email: string; onChanged: () => void }>) {
  const [editing, setEditing] = useState(false);
  const [address, setAddress] = useState("");
  const [codes, setCodes] = useState(NO_CODES);
  const [state, formAction, pending] = useActionState(
    async (prev: EmailChangeState, formData: FormData) => {
      const intent = formData.get("intent");
      const next = await reduce(prev, formData);

      setCodes(current => codesAfter(current, intent, next));
      setEditing(false);
      if (intent === "cancel" || next.step === "done") {
        setAddress("");
      }
      if (next.step === "done") {
        onChanged();
      }

      return next;
    },
    IDLE,
  );

  const shown = state.step === "done" ? (state.newEmail ?? email) : email;
  const cancelButton = (
    <button
      type="submit"
      name="intent"
      value="cancel"
      formNoValidate
      disabled={pending}
      className={secondaryClass}
    >
      Annuler
    </button>
  );

  function body() {
    if (state.step === "codes") {
      return (
        <form action={formAction} className="flex flex-col gap-3">
          {state.oldProof ? (
            <div className="flex flex-col gap-1 text-sm">
              <span>{OLD_LABEL}</span>
              <span className="font-medium text-emerald-700 dark:text-emerald-400">
                ✓ Confirmé
              </span>
            </div>
          ) : (
            <CodeField
              name="oldCode"
              label={OLD_LABEL}
              value={codes.old}
              onChange={old => setCodes(current => ({ ...current, old }))}
            />
          )}
          <CodeField
            name="newCode"
            label={`Code reçu sur ${state.newEmail}`}
            value={codes.new}
            onChange={code => setCodes(current => ({ ...current, new: code }))}
          />
          <ErrorText message={state.error} />
          <div className="flex flex-wrap gap-2">
            {/* First of the three: the one the Enter key presses. */}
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
              Renvoyer les codes
            </button>
            {cancelButton}
          </div>
        </form>
      );
    }

    if (editing || state.error) {
      return (
        <form action={formAction} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm">
            <span>Nouvelle adresse</span>
            <input
              name="email"
              type="email"
              autoComplete="email"
              required
              value={address}
              onChange={event => setAddress(event.target.value)}
              className={fieldClass}
            />
          </label>
          <ErrorText message={state.error} />
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={pending} className={primaryClass}>
              Envoyer les codes
            </button>
            {cancelButton}
          </div>
        </form>
      );
    }

    return (
      <button
        type="button"
        onClick={() => setEditing(true)}
        className={`${secondaryClass} self-start`}
      >
        Changer
      </button>
    );
  }

  return (
    <div className={cardClass}>
      <span className="break-all font-medium">{shown}</span>
      {body()}
    </div>
  );
}
