"use client";

import { useActionState, useState } from "react";

import { ErrorText } from "@/components/ErrorText";
import { cardClass, fieldClass } from "@/components/ui";
import {
  confirmEmailCode,
  type EmailChangeState,
  resendCodes,
  startEmailChange,
} from "@/lib/auth/email-change";

const IDLE: EmailChangeState = { step: "idle" };
const NO_CODES = { old: "", new: "" };

const primaryClass =
  "rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:opacity-60";
const secondaryClass =
  "rounded-lg border border-black/15 px-4 py-2 text-sm transition hover:bg-black/5 disabled:opacity-60 dark:border-white/15 dark:hover:bg-white/5";

type Which = keyof typeof NO_CODES;
type Action = (formData: FormData) => void;

/**
 * Which server action answers a submission: the button pressed (`intent`),
 * else the code form it came from (`which`), else the new address.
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
  if (formData.has("which")) {
    return confirmEmailCode(prev, formData);
  }

  return startEmailChange(prev, formData);
}

/** One of the two code fields, or « ✓ Confirmé » once its code went through. */
function CodeForm({
  which,
  label,
  confirmed,
  value,
  onChange,
  action,
  pending,
}: Readonly<{
  which: Which;
  label: string;
  confirmed: boolean | undefined;
  value: string;
  onChange: (value: string) => void;
  action: Action;
  pending: boolean;
}>) {
  if (confirmed) {
    return (
      <div className="flex flex-col gap-1 text-sm">
        <span>{label}</span>
        <span className="font-medium text-emerald-700 dark:text-emerald-400">
          ✓ Confirmé
        </span>
      </div>
    );
  }

  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="which" value={which} />
      <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
        <span>{label}</span>
        <input
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          required
          value={value}
          onChange={event => onChange(event.target.value)}
          className={fieldClass}
        />
      </label>
      <button type="submit" disabled={pending} className={primaryClass}>
        Valider
      </button>
    </form>
  );
}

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
      // Everything typed is dropped on cancel.
      if (intent === "cancel") {
        setCodes(NO_CODES);
        setAddress("");
      }

      const next = await reduce(prev, formData);
      // Codes typed before a resend are dead — once new ones really went out.
      // A resend that was refused issued none: what was typed still counts.
      if (intent === "resend" && !next.error) {
        setCodes(NO_CODES);
      }
      setEditing(false);
      if (next.step === "done") {
        setAddress("");
        setCodes(NO_CODES);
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
        <>
          <CodeForm
            which="old"
            label="Code reçu sur ton adresse actuelle"
            confirmed={state.confirmedOld}
            value={codes.old}
            onChange={old => setCodes(current => ({ ...current, old }))}
            action={formAction}
            pending={pending}
          />
          <CodeForm
            which="new"
            label={`Code reçu sur ${state.newEmail}`}
            confirmed={state.confirmedNew}
            value={codes.new}
            onChange={code => setCodes(current => ({ ...current, new: code }))}
            action={formAction}
            pending={pending}
          />
          <ErrorText message={state.error} />
          <form action={formAction} className="flex flex-wrap gap-2">
            <button
              type="submit"
              name="intent"
              value="resend"
              disabled={pending}
              className={secondaryClass}
            >
              Renvoyer les codes
            </button>
            {cancelButton}
          </form>
        </>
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
