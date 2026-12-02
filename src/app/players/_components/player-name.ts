import type { Player } from "@/lib/domain";

/** A name as the duplicate check sees it: case and outer spaces ignored. */
function normalize(name: string): string {
  return name.trim().toLowerCase();
}

/**
 * Whether somebody already goes by `name` — the player being renamed aside, so
 * changing « alice » to « Alice » is not refused as taken by herself.
 */
export function nameTaken(
  players: readonly Player[],
  name: string,
  except?: Player["id"],
): boolean {
  return players.some(
    p => p.id !== except && normalize(p.name) === normalize(name),
  );
}

/** The name field, creating or renaming: red once the name is refused. */
export function nameInputClass(invalid: boolean): string {
  return `rounded-lg border bg-white px-3 py-2 outline-none dark:bg-zinc-900 ${
    invalid
      ? "border-red-500 focus:border-red-500"
      : "border-black/15 focus:border-indigo-500 dark:border-white/15"
  }`;
}
