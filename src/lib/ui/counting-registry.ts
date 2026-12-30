/**
 * Whether this phone is counting the points of a party, as a store the whole
 * app can read: the play screen knows it, the banners in the root layout have
 * no React tree to find it in. Held by {@link LeaveGuard}, which is up exactly
 * while a sheet would be lost.
 */

let holds = 0;
let leaving = false;
const listeners = new Set<() => void>();

/** Declares a count under way and returns the release; released once. */
export function holdCounting(): () => void {
  holds += 1;
  notify();

  let released = false;

  return () => {
    if (released) {
      return;
    }

    released = true;
    holds -= 1;
    notify();
  };
}

/**
 * The table has just agreed to lose the sheet in the app's own words: the
 * browser is not to ask a second time. For good, the page being on its way out.
 */
export function agreeToLeave() {
  leaving = true;
}

/** Whether losing the sheet has been agreed to. */
export function isLeaveAgreed(): boolean {
  return leaving;
}

/** Whether this phone is counting. */
export function isCounting(): boolean {
  return holds > 0;
}

/** Subscribes to a count starting or stopping, returning the unsubscribe. */
export function subscribeCounting(listener: () => void): () => void {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

function notify() {
  for (const listener of listeners) {
    listener();
  }
}
