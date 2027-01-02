/**
 * The words a list of games says about each of them.
 *
 * Pure: no vendor types, unit-tested.
 */

import type { BoardgameEntry, BoardgameSort } from "./boardgame-filters";

/** « 3–4 joueurs », or `null` when the box does not give both bounds. */
function playersLabel(min: number | null, max: number | null): string | null {
  if (min === null || max === null) {
    return null;
  }

  const range = min === max ? String(min) : `${min}–${max}`;

  return `${range} joueur${max > 1 ? "s" : ""}`;
}

/** The line under a game's name: its table sizes and how long it lasts. */
export function boardgameMeta({
  boardgame,
  durationMin,
}: BoardgameEntry): string {
  const parts = [
    playersLabel(boardgame.minPlayers, boardgame.maxPlayers),
    durationMin === null ? null : `~${durationMin} min`,
  ].filter(part => part !== null);

  return parts.join(" · ") || "Aucune info";
}

/**
 * The figure the current order is read on — the number of parties or the day of
 * the last one — or `null` when the order is by name.
 */
export function sortFigure(
  { plays, lastPlayedAt }: BoardgameEntry,
  sort: BoardgameSort,
): string | null {
  if (sort === "name") {
    return null;
  }

  if (plays === 0) {
    return "jamais joué";
  }

  if (sort === "mostPlayed" || lastPlayedAt === null) {
    return `${plays} partie${plays > 1 ? "s" : ""}`;
  }

  return `dernière partie le ${new Date(lastPlayedAt).toLocaleDateString("fr-FR")}`;
}

/** How many games the filters leave, said at the foot of their panel. */
export function shownNote(count: number): string {
  if (count === 0) {
    return "Aucun jeu affiché.";
  }

  return count === 1 ? "1 jeu affiché." : `${count} jeux affichés.`;
}

/** What a duration filter says of the games it hides for want of a length. */
export function unknownDurationNote(count: number): string | null {
  if (count === 0) {
    return null;
  }

  return count === 1
    ? "1 jeu sans durée connue est masqué."
    : `${count} jeux sans durée connue sont masqués.`;
}
