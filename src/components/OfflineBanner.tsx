"use client";

import { useOnline } from "@/lib/hooks/use-online";

/**
 * Says that the phone lost the network, on every screen, signed in or not.
 *
 * It takes room rather than covering anything: `data-offline-banner` is what
 * globals.css sets `--offline-h` from, and the screens sized to the viewport
 * leave it that much. Hence a fixed height, wide enough for the text on two
 * lines on the narrowest phones.
 */
export function OfflineBanner() {
  if (useOnline()) {
    return null;
  }

  return (
    <div
      role="status"
      data-offline-banner=""
      className="h-[var(--offline-h)] bg-zinc-800 pt-[env(safe-area-inset-top)] text-white dark:bg-zinc-700"
    >
      <p className="mx-auto flex h-full max-w-2xl items-center px-4 text-sm leading-5">
        Hors connexion. Tes changements ne peuvent pas être enregistrés pour
        l&apos;instant.
      </p>
    </div>
  );
}
