import { Modal } from "@/components/Modal";
import { ModalHeader } from "@/components/ModalHeader";
import { modalCardClass } from "@/components/ui";

/**
 * Sets a player's season by hand. One tap does it: it is a correction the table
 * is waiting on, and another tap undoes it.
 */
export function SeasonDialog({
  name,
  seasons,
  season,
  onPick,
  onClose,
}: Readonly<{
  name: string;
  seasons: string[];
  /** The season the player is in, 1-based. */
  season: number;
  onPick: (season: number) => void;
  onClose: () => void;
}>) {
  return (
    <Modal
      onClose={onClose}
      label={`Saison de ${name}`}
      className={`${modalCardClass} max-w-xs`}
    >
      <ModalHeader
        title={`Saison de ${name}`}
        hint="Les tours ne changent pas."
        onClose={onClose}
      />

      <div className="flex flex-col gap-2 overflow-y-auto p-4">
        {seasons.map((label, i) => (
          <button
            key={label}
            type="button"
            onClick={() => (i + 1 === season ? onClose() : onPick(i + 1))}
            aria-pressed={i + 1 === season}
            className={`rounded-lg border px-4 py-3 text-left font-medium transition ${
              i + 1 === season
                ? "border-indigo-500 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300"
                : "border-black/10 hover:bg-black/5 dark:border-white/15 dark:hover:bg-white/5"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
    </Modal>
  );
}
