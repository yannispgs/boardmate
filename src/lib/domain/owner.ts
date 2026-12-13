import { PARIS_DATE } from "./paris-date";

/** One open session of an account, as Administration › Connexions shows it. */
export interface OwnerSession {
  id: string;
  createdAt: Date;
  lastActiveAt: Date;
  userAgent: string | null;
  /**
   * The friend's IP from the login pass, or Supabase's own when the session
   * has no pass (`ipVerified` false then: it may well be a server's).
   */
  ip: string | null;
  ipVerified: boolean;
  country: string | null;
  city: string | null;
}

/** An account with its open sessions; a blocked one may have none left. */
export interface OwnerAccount {
  userId: string;
  email: string;
  /** Set and ahead of now: blocked (`isBlocked`). */
  bannedUntil: Date | null;
  sessions: OwnerSession[];
}

/** The block durations the page offers, and the only ones the database takes. */
export type BlockDuration = "1h" | "24h" | "7d" | "forever";

export const BLOCK_DURATIONS: ReadonlyArray<{
  value: BlockDuration;
  label: string;
}> = [
  { value: "1h", label: "1 h" },
  { value: "24h", label: "24 h" },
  { value: "7d", label: "7 jours" },
  { value: "forever", label: "Jusqu'au déblocage" },
];

const HOUR = 3_600_000;

const SPANS: Record<Exclude<BlockDuration, "forever">, number> = {
  "1h": HOUR,
  "24h": 24 * HOUR,
  "7d": 7 * 24 * HOUR,
};

/** End of a block starting `now`; `"infinity"` until unblocked. */
export function blockUntil(
  duration: BlockDuration,
  now: Date,
): Date | "infinity" {
  return duration === "forever"
    ? "infinity"
    : new Date(now.getTime() + SPANS[duration]);
}

export function isBlocked(bannedUntil: Date | null, now: Date): boolean {
  return bannedUntil !== null && bannedUntil.getTime() > now.getTime();
}

// A block « until unblocked » is stored a hundred years ahead (GoTrue cannot
// read `infinity`); anything past fifty is read as that.
const FOR_GOOD = 50 * 365 * 24 * HOUR;

/** « Jusqu'au déblocage », or « Jusqu'au <date> » for a block that ends. */
export function blockedUntilLabel(bannedUntil: Date, now: Date): string {
  return bannedUntil.getTime() - now.getTime() > FOR_GOOD
    ? "Jusqu'au déblocage"
    : `Jusqu'au ${PARIS_DATE.format(bannedUntil)}`;
}

/** The owner's account cannot be blocked. */
export class OwnerAccountBlockError extends Error {
  constructor() {
    super("Le compte du propriétaire ne peut pas être bloqué");
    this.name = "OwnerAccountBlockError";
  }
}

/** What to tell the owner when a block fails. */
export function blockFailureMessage(error: unknown): string {
  return error instanceof OwnerAccountBlockError
    ? "Ton propre compte ne peut pas être bloqué."
    : "Impossible de bloquer ce compte.";
}
