"use client";

import { useEffect, useRef } from "react";

import { onNetworkReturn } from "@/lib/ui/network-status";

/**
 * Runs `refresh` each time the network returns, so a screen whose loading
 * failed, or that missed what happened meanwhile, heals by itself.
 *
 * For reads only: a write replayed on its own could count twice.
 */
export function useRefreshOnReturn(refresh: () => unknown): void {
  const latest = useRef(refresh);

  useEffect(() => {
    latest.current = refresh;
  });

  useEffect(() => onNetworkReturn(() => void latest.current()), []);
}
