import { FilterIcon } from "@/components/icons";
import { iconButtonClass } from "@/components/ui";

/**
 * The funnel of a screen heading, opening and folding a filter panel. Folding
 * leaves the criteria in place, so it carries a count of what is still on.
 */
export function FilterToggle({
  label,
  open,
  count,
  onToggle,
}: Readonly<{
  /** What the funnel is for, e.g. "Filtrer les parties". */
  label: string;
  open: boolean;
  /** Criteria currently on. */
  count: number;
  onToggle: () => void;
}>) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={open ? "Masquer les filtres" : label}
      title={label}
      className={`relative ${iconButtonClass} ${
        open || count > 0 ? "bg-black/5 dark:bg-white/10" : ""
      }`}
    >
      <FilterIcon />
      {count > 0 ? (
        <span className="absolute -right-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-indigo-600 px-1 text-[0.625rem] font-semibold text-white">
          {count}
        </span>
      ) : null}
    </button>
  );
}
