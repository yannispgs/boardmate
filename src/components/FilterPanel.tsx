import type { ReactNode } from "react";

import { outlineTextButtonClass } from "@/components/ui";

/**
 * The box a screen's criteria sit in, with the one button that clears them —
 * offered only while there is something to clear.
 */
export function FilterPanel({
  onClear,
  children,
}: Readonly<{
  /** Clears every criterion; left out when none is on. */
  onClear?: () => void;
  children: ReactNode;
}>) {
  return (
    <div className="mt-3 flex flex-col gap-4 rounded-xl border border-black/10 p-4 dark:border-white/10">
      {children}

      {onClear === undefined ? null : (
        <button
          type="button"
          onClick={onClear}
          className={outlineTextButtonClass}
        >
          Tout effacer
        </button>
      )}
    </div>
  );
}
