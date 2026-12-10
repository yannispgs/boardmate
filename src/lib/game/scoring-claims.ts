import type { ScoringLock } from "@/lib/repositories/types";

export const NOBODY: ScoringLock = { holder: null, lockedAt: null };

/** What the score-form claims of one party go through to the database. */
export interface ScoringClaimsPort {
  claim(options?: { takeOver?: boolean }): Promise<ScoringLock>;
  release(): Promise<void>;
  /** Gives the form back as the page goes away: it cannot wait on anything. */
  releaseOnExit(): void;
}

export interface ScoringClaims {
  /** Shows who holds the form: an answer to a claim, or a live reading. */
  show(lock: ScoringLock): void;
  /** Asks for the form; resolves to whether this phone now holds it. */
  claim(options?: { takeOver?: boolean }): Promise<boolean>;
  /** Gives the form back, if this phone holds it or a claim brings it back. */
  release(): Promise<void>;
  /** The page goes away (tab closed, app sent off). */
  leavePage(): void;
  /** The screen goes away (another page of the app). */
  leaveScreen(): void;
}

/**
 * The score-form claims of one phone, kept apart from the screen so their
 * order can be tested: answers come back late and out of turn on a slow
 * network, and the form must end up held only if the player's last gesture
 * asked for it.
 *
 * - `asking` is raised while a claim made by opening the sheet is on its way
 *   (a take-over opens the sheet only once it has been given).
 * - A release waits for the claim on its way, whose form is this phone's to
 *   give back — unless the player has asked again since: that newer claim
 *   wins, and the release is dropped.
 * - Leaving gives the form back, including the one a claim still on its way
 *   brings back.
 */
export function createScoringClaims(
  port: ScoringClaimsPort,
  onShow: (lock: ScoringLock) => void,
  onAsking: (asking: boolean) => void,
): ScoringClaims {
  let held = false;
  // The claim on its way, if one is.
  let pending: Promise<ScoringLock> | null = null;
  // Counts the claims, so a release can tell whether one came after it.
  let claims = 0;

  const show = (lock: ScoringLock) => {
    held = lock.holder === "me";
    onShow(lock);
  };

  return {
    show,

    async claim(options) {
      claims += 1;

      const asked = port.claim(options);

      pending = asked;
      onAsking(!options?.takeOver);

      try {
        const claimed = await asked;

        show(claimed);

        return claimed.holder === "me";
      } finally {
        if (pending === asked) {
          pending = null;
          onAsking(false);
        }
      }
    },

    async release() {
      const asOf = claims;

      await pending?.catch(() => null);

      if (claims !== asOf || !held) {
        return;
      }

      await port.release();

      if (claims === asOf) {
        show(NOBODY);
      }
    },

    leavePage() {
      // The claim on its way cannot be waited for: the release is sent after
      // it, and the database most often gets them in that order.
      if (held || pending !== null) {
        port.releaseOnExit();
      }
    },

    leaveScreen() {
      const claim = pending;

      if (held) {
        void port.release();
      } else if (claim !== null) {
        void claim
          .then(got => (got.holder === "me" ? port.release() : null))
          .catch(() => null);
      }
    },
  };
}
