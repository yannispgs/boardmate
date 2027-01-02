// Shared Tailwind class strings reused across cards/lists, so the styling of
// an icon button or a section heading lives in one place.

// `shrink-0`: an icon button is its icon. Beside a text column that is allowed
// to shrink, a flex row would otherwise squeeze the buttons instead — and on a
// narrow screen the squeezing lands on the text, which loses its own name.
const outlinedButtonBase =
  "shrink-0 rounded-md border border-black/10 transition hover:bg-black/5 dark:border-white/15 dark:hover:bg-white/5";

export const iconButtonClass = `${outlinedButtonBase} p-1.5`;

/**
 * The same button, saying its name out loud. An icon alone is read as a hint
 * about the screen you are on; a word beside it is what tells a reader the
 * button leads somewhere. Use it wherever the icon would otherwise pass for an
 * info bubble.
 */
export const iconLabelButtonClass = `${outlinedButtonBase} inline-flex items-center gap-1.5 px-2.5 py-1.5 text-sm font-medium`;

export const dangerIconButtonClass =
  "shrink-0 rounded-md border border-black/10 p-1.5 text-red-600 transition hover:bg-red-50 dark:border-white/15 dark:text-red-400 dark:hover:bg-red-950/40";

export const sectionHeadingClass =
  "text-xs font-semibold uppercase tracking-wide text-zinc-400";

/** A small outlined text button, sitting at the start of its column. */
export const outlineTextButtonClass =
  "self-start rounded-lg border border-black/10 px-3 py-1.5 text-sm transition hover:bg-black/5 dark:border-white/15 dark:hover:bg-white/5";

/** A card of « Mon compte »: a bordered column. */
export const cardClass =
  "flex flex-col gap-2 rounded-xl border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-zinc-900";

/** A small outlined text button in the danger tone (revoke, disconnect). */
export const roseOutlineButtonClass =
  "self-start rounded-lg border border-black/15 text-sm font-medium text-rose-700 transition hover:bg-black/5 dark:border-white/15 dark:text-rose-400 dark:hover:bg-white/5";

/** A score cell of a sheet: a small number box, its figure right-aligned. */
export const scoreInputClass =
  "no-spinners w-11 rounded-md border border-black/15 bg-white px-1 py-1 text-right tabular-nums outline-none focus:border-indigo-500 dark:border-white/15 dark:bg-zinc-900";

/** A text/number/select field, bordered to match the buttons beside it. */
export const fieldClass =
  "rounded-lg border border-black/10 px-3 py-2 text-sm dark:border-white/15";

/**
 * A modal card: a column that never outgrows the **visible** viewport, so its
 * header and its footer are always reachable and its body scrolls between them.
 * Add the width it wants (`max-w-md`…).
 *
 * `dvh` and not `lvh`: the large viewport is the phone's screen **with the
 * browser bars hidden**, so a card measured on it hangs under the toolbar and
 * takes its own footer with it. Goes on `Modal` itself: the `100%` of its
 * height is measured on the modal, and means nothing on a child of the card.
 */
export const modalCardClass =
  "flex max-h-[min(90dvh,100%)] w-full flex-col rounded-xl border border-black/10 bg-white shadow-xl dark:border-white/10 dark:bg-zinc-900";

/** A pill-shaped choice, filled in when it is the one in force. */
export const chipClass = (active: boolean) =>
  `rounded-full border px-3 py-1 text-sm transition ${
    active
      ? "border-indigo-500 bg-indigo-500/10 font-medium text-indigo-700 dark:text-indigo-300"
      : "border-black/10 hover:bg-black/5 dark:border-white/15 dark:hover:bg-white/5"
  }`;
