/**
 * One of a few answers side by side, sized for a thumb: gold once picked when
 * it wins, indigo when it does not.
 */
export function choiceButtonClass(picked: boolean, wins: boolean): string {
  const base =
    "min-h-12 min-w-0 flex-1 basis-0 rounded-lg border px-2 py-1.5 text-center text-sm leading-tight transition disabled:opacity-60";

  if (!picked) {
    return `${base} border-black/15 hover:border-indigo-400 dark:border-white/15`;
  }

  return wins
    ? `${base} border-amber-500 bg-amber-500/15 font-semibold`
    : `${base} border-indigo-500 bg-indigo-500/15 font-semibold`;
}
