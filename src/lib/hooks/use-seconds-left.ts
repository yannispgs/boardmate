"use client";

import { useEffect, useState } from "react";

import { secondsLeft } from "@/lib/auth/mail-interval";

/**
 * Whole seconds left before `deadlineMs`, read from the clock every second
 * and again as soon as the page is shown (a phone in the background or
 * locked stops its timers, then comes back to a count that is behind).
 * Stops ticking once the deadline has passed.
 */
export function useSecondsLeft(deadlineMs: number): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let id: ReturnType<typeof setInterval> | undefined;
    const refresh = () => {
      const at = Date.now();
      setNow(at);

      if (at >= deadlineMs) {
        clearInterval(id);
      }
    };

    refresh();
    id = setInterval(refresh, 1000);
    document.addEventListener("visibilitychange", refresh);

    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [deadlineMs]);

  return secondsLeft(deadlineMs, now);
}
