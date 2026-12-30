"use client";

import { useCounting } from "@/lib/hooks/use-counting";
import { useOnline } from "@/lib/hooks/use-online";
import { useOutdated } from "@/lib/hooks/use-outdated";

/**
 * Says that a newer version is online, above everything on every screen, and
 * offers to reload: a page left open through a release may fail to save what is
 * typed into it. It never reloads by itself and cannot be dismissed.
 *
 * Like the offline banner it takes room rather than covering anything:
 * `data-update-banner` is what globals.css sets `--update-h` from, and whatever
 * fills the screen or sticks to its top leaves it that much. Hence a fixed
 * height, enough for the text on three lines on the narrowest phones.
 */
export function UpdateBanner() {
  const outdated = useOutdated();
  const counting = useCounting();
  const online = useOnline();

  if (!outdated) {
    return null;
  }

  const first = counting
    ? "Note les scores déjà saisis"
    : "Copie ta saisie en cours";

  return (
    <output
      data-update-banner=""
      className="sticky top-0 z-[60] block h-[var(--update-h)] bg-red-700 pt-[env(safe-area-inset-top)] text-white"
    >
      <span className="mx-auto flex h-full max-w-2xl flex-col justify-center gap-1.5 px-4 text-sm leading-5">
        <strong className="text-base leading-5">
          Une nouvelle version est en ligne
        </strong>
        <span>
          {first}, puis recharge : continuer ainsi peut provoquer des erreurs.
        </span>
        <button
          type="button"
          // Offline, reloading would only lose the page.
          disabled={!online}
          onClick={() => window.location.reload()}
          className="self-end rounded-lg bg-white px-4 py-1 font-semibold text-red-700 transition disabled:opacity-40"
        >
          Recharger
        </button>
      </span>
    </output>
  );
}
