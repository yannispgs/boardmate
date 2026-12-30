"use client";

import { useState } from "react";

import { ConfirmDialog } from "@/components/ConfirmDialog";
import { useCounting } from "@/lib/hooks/use-counting";
import { useOnline } from "@/lib/hooks/use-online";
import { useOutdated } from "@/lib/hooks/use-outdated";
import { agreeToLeave } from "@/lib/ui/counting-registry";

/**
 * Says that a newer version is online, above everything on every screen, and
 * offers to reload: a page left open through a release may fail to save what is
 * typed into it. It never reloads by itself and cannot be dismissed.
 *
 * While the points are being counted it asks before reloading: Safari on the
 * iPhone never shows the browser's own question, and the sheet would be gone.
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
  const [asking, setAsking] = useState(false);

  if (!outdated) {
    return null;
  }

  const first = counting
    ? "Note les scores déjà saisis"
    : "Copie ta saisie en cours";

  const reload = () => window.location.reload();

  return (
    <>
      <output
        data-update-banner=""
        className="sticky top-0 z-[60] block h-[var(--update-h)] bg-amber-600 pt-[env(safe-area-inset-top)] text-white"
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
            onClick={counting ? () => setAsking(true) : reload}
            className="self-end rounded-lg bg-white px-4 py-1 font-semibold text-amber-800 transition disabled:opacity-40"
          >
            Recharger
          </button>
        </span>
      </output>

      {/* On the banner's own level, for the count sheet not to cover it, and dark
          like the play screen, the only one that counts. */}
      {asking && counting ? (
        <div className="dark relative z-[60] text-zinc-100">
          <ConfirmDialog
            message="Tu es en train de compter les points. Recharger la page ?"
            warning="Les scores saisis seront perdus et devront être saisis à nouveau."
            confirmLabel="Recharger"
            onConfirm={() => {
              agreeToLeave();
              reload();
            }}
            onCancel={() => setAsking(false)}
          />
        </div>
      ) : null}
    </>
  );
}
