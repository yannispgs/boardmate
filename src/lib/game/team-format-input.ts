/**
 * The team formats of a boardgame as the editor holds them while they are
 * typed, and what keeps them from being saved.
 *
 * Pure: no vendor types, unit-tested.
 */

import { newEditorKey } from "./editor-key";
import { repeatedPlayerCount } from "./team-mode";

/** One team format as typed: strings, so a half-typed number is not rewritten. */
export interface TeamFormatInput {
  /** The row's own key in the editor, never saved. */
  id: string;
  players: string;
  teams: string;
  alternateSeats: boolean;
}

/** A blank format row, with a key of its own. */
export function newTeamFormat(): TeamFormatInput {
  return { id: newEditorKey(), players: "", teams: "2", alternateSeats: false };
}

const TEAM_FORMAT_ERROR =
  "Les équipes doivent être de même taille (au moins 2).";

/** Whole numbers only; at least two teams of at least two players, all the same size. */
function isValidTeamFormat(f: TeamFormatInput): boolean {
  const players = Number(f.players);
  const teams = Number(f.teams);

  return (
    f.players.trim() !== "" &&
    f.teams.trim() !== "" &&
    Number.isInteger(players) &&
    Number.isInteger(teams) &&
    teams >= 2 &&
    players >= teams * 2 &&
    players % teams === 0
  );
}

/**
 * What keeps the formats from being saved, or null: a format whose teams are
 * not of one size, then two formats for the same player count — the game
 * would only ever offer the first.
 */
export function teamFormatsError(
  formats: readonly TeamFormatInput[],
): string | null {
  if (!formats.every(isValidTeamFormat)) {
    return TEAM_FORMAT_ERROR;
  }

  const repeated = repeatedPlayerCount(formats.map(f => Number(f.players)));

  return repeated === null
    ? null
    : `Un seul format par nombre de joueurs : il y en a deux pour ${repeated} joueurs.`;
}
