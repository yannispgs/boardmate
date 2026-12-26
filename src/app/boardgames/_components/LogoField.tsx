"use client";

import { PencilIcon } from "@/components/icons";
import { LogoPicker } from "./LogoPicker";
import type { LogoField as LogoFieldState } from "./use-logo-field";

/**
 * The game's logo: the saved one shown untouched (`kept`) with a pencil to
 * replace it, or the picker — with a way back to the saved logo, when there is
 * one (`canCancel`).
 */
export function LogoField({
  logo,
  kept,
  canCancel,
  onError,
}: Readonly<{
  logo: LogoFieldState;
  kept: string | null;
  canCancel: boolean;
  onError: (message: string) => void;
}>) {
  if (kept) {
    return (
      <div className="flex flex-col gap-1">
        <span className="text-xs text-zinc-500">Logo</span>
        <div className="flex items-center gap-2">
          {/* biome-ignore lint/performance/noImgElement: arbitrary Storage URLs, no next/image loader configured yet */}
          <img
            src={kept}
            alt="Logo"
            className="h-12 w-12 shrink-0 rounded-lg object-cover"
          />
          <button
            type="button"
            onClick={logo.startEdit}
            aria-label="Modifier le logo"
            title="Modifier le logo"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-black/15 text-zinc-500 transition hover:border-indigo-400 hover:text-indigo-600 dark:border-white/15"
          >
            <PencilIcon className="h-4 w-4" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <LogoPicker logo={logo} onPasteError={onError} />
      {canCancel ? (
        <button
          type="button"
          onClick={logo.cancelEdit}
          className="self-start text-xs text-zinc-500 transition hover:underline"
        >
          Annuler la modification du logo
        </button>
      ) : null}
    </div>
  );
}
