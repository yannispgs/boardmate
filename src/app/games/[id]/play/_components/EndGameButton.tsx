"use client";

/**
 * The closed state every end control shares: one button that opens it. It says
 * what the tap actually does, which is not always ending the game — a sheet to
 * fill in first deserves to say so.
 */
export function EndGameButton({
  onClick,
  label = "Terminer la partie",
  disabled = false,
}: Readonly<{ onClick: () => void; label?: string; disabled?: boolean }>) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="rounded-lg bg-amber-400 px-4 py-2 text-sm font-semibold text-black transition hover:bg-amber-300 disabled:opacity-60"
    >
      {label}
    </button>
  );
}
