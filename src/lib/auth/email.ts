/**
 * Shape check for an e-mail address. Lives outside `actions.ts` because a
 * "use server" file may only export async functions.
 */
export const EMAIL_RE = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;
