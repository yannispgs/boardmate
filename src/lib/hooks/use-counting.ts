"use client";

import { useSyncExternalStore } from "react";

import { isCounting, subscribeCounting } from "@/lib/ui/counting-registry";

/**
 * Whether this phone is counting the points. The server render says no: a
 * count only ever starts from a tap.
 */
export function useCounting(): boolean {
  return useSyncExternalStore(subscribeCounting, isCounting, () => false);
}
