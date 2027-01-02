"use client";

/** Closes an end-of-game form without recording anything. */
export function CancelLink({ onClick }: Readonly<{ onClick: () => void }>) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="text-xs text-zinc-500 hover:underline"
    >
      Annuler
    </button>
  );
}
