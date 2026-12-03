"use client";

/**
 * The only control of the preparation phase: the table has set the box up and
 * starts its first turn. It stands where « Tour suivant » will be, so the
 * thumb that launches the game is already on the button it plays with.
 */
export function LaunchControl({
  disabled,
  onLaunch,
}: Readonly<{ disabled: boolean; onLaunch: () => void }>) {
  return (
    <button
      type="button"
      onClick={onLaunch}
      disabled={disabled}
      className="w-full max-w-sm rounded-xl bg-indigo-600 px-3 py-4 text-lg font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-60"
    >
      Lancer la partie →
    </button>
  );
}
