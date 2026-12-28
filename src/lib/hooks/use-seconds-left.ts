"use client";

import { useCallback, useSyncExternalStore } from "react";

import { secondsLeft } from "@/lib/auth/mail-interval";

/**
 * Whole seconds left before `deadlineMs`. The clock is read on every render,
 * never kept from an earlier one, so a new deadline counts from the present
 * at once. It is read again every second, and as soon as the page is shown (a
 * phone in the background or locked stops its timers, then comes back to a
 * count that is behind). Stops ticking once the deadline has passed.
 */
export function useSecondsLeft(deadlineMs: number): number {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const id = setInterval(() => {
        // Judged before the reading `onChange` triggers: a deadline falling in
        // between then costs one more tick, not a count stuck at 1.
        const over = Date.now() >= deadlineMs;
        onChange();

        if (over) {
          clearInterval(id);
        }
      }, 1000);
      document.addEventListener("visibilitychange", onChange);

      return () => {
        clearInterval(id);
        document.removeEventListener("visibilitychange", onChange);
      };
    },
    [deadlineMs],
  );
  const read = () => secondsLeft(deadlineMs, Date.now());

  return useSyncExternalStore(subscribe, read, read);
}
