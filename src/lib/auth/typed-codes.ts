import type { EmailChangeState } from "@/lib/auth/email-change";

/** What is typed in the two code fields of the address change. */
export interface TypedCodes {
  old: string;
  new: string;
}

export const NO_CODES: TypedCodes = { old: "", new: "" };

/**
 * What stays typed once the form got its `answer` to the button pressed
 * (`intent`). Cancelling drops it all, and so does the end of the change. A
 * resend makes the earlier codes dead only if new ones really went out: a
 * refused one issued none, and what was typed still counts.
 */
export function codesAfter(
  typed: TypedCodes,
  intent: FormDataEntryValue | null,
  answer: EmailChangeState,
): TypedCodes {
  const resent = intent === "resend" && !answer.error;

  return intent === "cancel" || resent || answer.step === "done"
    ? NO_CODES
    : typed;
}
