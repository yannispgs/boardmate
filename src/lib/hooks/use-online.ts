"use client";

import { useSyncExternalStore } from "react";

import { isOnline, subscribeNetwork } from "@/lib/ui/network-status";

/**
 * Whether the phone is on a network. The server render says yes: a page that
 * has just been served came over one.
 */
export function useOnline(): boolean {
  return useSyncExternalStore(subscribeNetwork, isOnline, () => true);
}
