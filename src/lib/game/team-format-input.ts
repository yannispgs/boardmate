/**
 * The team formats of a boardgame as the editor holds them while they are
 * typed, and what keeps them from being saved.
 *
 * Pure: no vendor types, unit-tested.
 */

import type { TeamFormat } from "@/lib/domain";

import { newEditorKey } from "./editor-key";
import { MIN_TEAM_SIZE, sharedPlayerCount, teamSizeRule } from "./team-mode";

/** One team format as typed: strings, so a half-typed number is not rewritten. */
export interface TeamFormatInput {
  /** The row's own key in the editor, never saved. */
  id: string;
  players: string;
  /** The highest player count it holds at; empty for `players` alone. */
  maxPlayers: string;
  teams: string;
  alternateSeats: boolean;
  uneven: boolean;
  teamsOnly: boolean;
}

/** A blank format row, with a key of its own. */
export function newTeamFormat(): TeamFormatInput {
  return {
    id: newEditorKey(),
    players: "",
    maxPlayers: "",
    teams: "2",
    alternateSeats: false,
    uneven: false,
    teamsOnly: false,
  };
}

/** A saved format as the editor opens it, with a key of its own. */
export function teamFormatInputOf(f: TeamFormat): TeamFormatInput {
  return {
    id: newEditorKey(),
    players: String(f.players),
    maxPlayers: f.maxPlayers?.toString() ?? "",
    teams: String(f.teams),
    alternateSeats: f.alternateSeats,
    uneven: f.uneven ?? false,
    teamsOnly: f.teamsOnly ?? false,
  };
}

/**
 * The row with teams of any size allowed or not. Uneven teams can't be seated
 * turn about: allowing them gives that up.
 */
export function withUnevenTeams(
  uneven: boolean,
): Partial<Pick<TeamFormatInput, "uneven" | "alternateSeats">> {
  return uneven ? { uneven, alternateSeats: false } : { uneven };
}

/** The lowest and highest player counts of a row: one and the same by default. */
function playerRange(f: TeamFormatInput): [min: number, max: number] {
  const min = Number(f.players);

  return [min, f.maxPlayers.trim() === "" ? min : Number(f.maxPlayers)];
}

/**
 * The format to save, from a valid row. A key that changes nothing is left out,
 * so a format with no use for the optional ones is stored as it always was.
 */
export function teamFormatOf(f: TeamFormatInput): TeamFormat {
  const [players, maxPlayers] = playerRange(f);

  return {
    players,
    teams: Number(f.teams),
    alternateSeats: f.alternateSeats && !f.uneven,
    ...(maxPlayers === players ? {} : { maxPlayers }),
    ...(f.uneven ? { uneven: true } : {}),
    ...(f.teamsOnly ? { teamsOnly: true } : {}),
  };
}

const EQUAL_TEAMS_ERROR =
  "Les équipes doivent être de même taille (au moins 2).";

const TEAM_COUNT_ERROR = "Il faut au moins 2 équipes.";

const PLAYER_RANGE_ERROR =
  "Le nombre de joueurs maximum d'un format ne peut pas être plus petit que son minimum.";

/** Why the teams of a row don't hold up, naming the field at fault. */
function sizeError(f: TeamFormatInput): string {
  if (!f.uneven) {
    return EQUAL_TEAMS_ERROR;
  }

  return Number(f.teams) < 2 ? TEAM_COUNT_ERROR : teamSizeRule(f);
}

/**
 * What is wrong with one row, or null. Whole numbers only; at least two teams
 * of at least two players, all the same size unless they may be uneven; and a
 * highest player count, when given, that is not under the lowest.
 */
function teamFormatError(f: TeamFormatInput): string | null {
  const [players, maxPlayers] = playerRange(f);
  const teams = Number(f.teams);
  const fits = (count: number) => f.uneven || count % teams === 0;

  if (
    f.players.trim() === "" ||
    ![players, maxPlayers, teams].every(Number.isInteger) ||
    teams < 2 ||
    players < teams * MIN_TEAM_SIZE ||
    !fits(players) ||
    !fits(maxPlayers)
  ) {
    return sizeError(f);
  }

  return maxPlayers < players ? PLAYER_RANGE_ERROR : null;
}

/**
 * What keeps the formats from being saved, or null: a format of its own whose
 * teams don't hold up, then two formats for the same player count — the game
 * would only ever offer the first.
 */
export function teamFormatsError(
  formats: readonly TeamFormatInput[],
): string | null {
  const error = formats.map(teamFormatError).find(e => e !== null);

  if (error !== undefined) {
    return error;
  }

  const repeated = sharedPlayerCount(formats.map(playerRange));

  return repeated === null
    ? null
    : `Un seul format par nombre de joueurs : il y en a deux pour ${repeated} joueurs.`;
}
