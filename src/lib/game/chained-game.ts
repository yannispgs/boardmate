/**
 * Dealing the next party without leaving the table.
 *
 * Some games are played one short party after another — a Papayoo deal lasts a
 * quarter of an hour, and the evening is a dozen of them. Walking back through
 * « Parties » → « Nouvelle partie » → jeu → joueurs between two deals takes
 * longer than the deal itself, so the score sheet offers to open the next one
 * directly.
 *
 * The next party is the same one again: same players in the same seats, same
 * config, same extensions. Nothing is asked, because nothing changed — the table
 * did not get up — though it may on the way: somebody arrives or goes home,
 * which changes the players and keeps the game as it was set up, and the lead
 * may go to somebody else, which moves the first seat round and nobody's
 * neighbours. It is still
 * **shown** before it is dealt: chaining is the one
 * way into a party that never passes the funnel, so the recap on the
 * confirmation is the only place that setup is ever read.
 *
 * Pure: no vendor types, unit-tested.
 */

import type {
  BoardgameId,
  ConfigId,
  ConfigValues,
  ExtensionId,
  ExtensionScenarioId,
  GameMode,
  GameSessionId,
  NewGame,
  PlayerId,
  ScoringSpec,
  TeamFormat,
} from "@/lib/domain";

import { rotateToFirst } from "./first-player-wheel";
import { initialScoreFor } from "./scoring";
import {
  formatFor,
  refilledTeams,
  seatForTeams,
  teamsAreValid,
} from "./team-mode";

/** What dealing the same party again needs to know about the current one. */
export interface ChainableGame {
  sessionId: GameSessionId;
  boardgameId: BoardgameId;
  configId: ConfigId | null;
  configValues: ConfigValues | null;
  /** Absent → `classic`, as every party before teams. */
  mode?: GameMode;
  boardgame: Readonly<{
    scoring: ScoringSpec | null;
    teamFormats?: TeamFormat[] | null;
  }>;
  players: ReadonlyArray<{
    playerId: PlayerId;
    seatOrder: number;
    team?: number | null;
  }>;
  extensions: ReadonlyArray<{
    id: ExtensionId;
    scenarioId: ExtensionScenarioId | null;
  }>;
}

/**
 * The seats of the next party. Read from the seat order rather than from the
 * array, so the players sit down again in the order they are playing in, not the
 * order the query happened to return them — then turned so `leader` starts, when
 * the table has drawn one.
 */
export function chainedSeats<
  P extends { playerId: PlayerId; seatOrder: number },
>(players: readonly P[], leader: PlayerId | null): P[] {
  const seated = [...players].sort((a, b) => {
    return a.seatOrder - b.seatOrder;
  });

  return rotateToFirst(
    seated,
    seated.findIndex(p => {
      return p.playerId === leader;
    }),
  );
}

/**
 * The table turned so `leader` starts, everybody keeping their neighbours. A
 * leader who is not at it — or no leader — leaves it as it is.
 */
export function ledBy<T>(
  seats: readonly T[],
  leader: T | null,
  same: (seat: T, leader: T) => boolean = Object.is,
): T[] {
  return rotateToFirst(
    [...seats],
    leader === null ? -1 : seats.findIndex(s => same(s, leader)),
  );
}

/**
 * The party to open once this one is recorded: this one, dealt again, led by
 * `leader` when the table drew one — and sat by `table`, in seat order, when
 * players came or went, or else by the players of this one in their seats.
 *
 * It joins the session of the party it follows, so the evening stays one row of
 * the list however many deals it ends up being.
 */
export function chainedGame(
  game: ChainableGame,
  leader: PlayerId | null = null,
  table: readonly PlayerId[] | null = null,
): NewGame {
  const { playerIds, teams } = chainedTable(game, leader, table);

  return {
    sessionId: game.sessionId,
    boardgameId: game.boardgameId,
    configId: game.configId,
    configValues: game.configValues,
    playerIds,
    ...(teams === undefined ? {} : { teams }),
    initialScore: initialScoreFor(game.boardgame.scoring),
    extensionIds: game.extensions.map(e => e.id),
    scenarioByExtension: scenarios(game.extensions),
  };
}

/**
 * The next party's seats, first seat first, and its teams when it carries
 * them. A party played in teams deals the same teams again as long as the
 * table still fits them: the same players, each still in his team, teams the
 * game has a format for. Somebody new, or somebody gone, and the next party is
 * a classic one — the teams were drawn for another table — unless the game is
 * only played in teams there: the teams are then made whole again, moving as
 * few players as possible ({@link refilledTeams}).
 * Teams seated turn about stay so: a table re-picked side by side is reseated
 * before the lead is turned round.
 */
export function chainedTable(
  game: ChainableGame,
  leader: PlayerId | null = null,
  table: readonly PlayerId[] | null = null,
): { playerIds: PlayerId[]; teams: number[] | undefined } {
  const seats = [
    ...(table ?? chainedSeats(game.players, null).map(p => p.playerId)),
  ];
  const carried = carriedTeams(game, seats);

  if (carried === null) {
    return { playerIds: ledBy(seats, leader), teams: undefined };
  }

  const seated = seatForTeams(carried.format, seats, carried.teams);
  const lead = leader === null ? -1 : seated.playerIds.indexOf(leader);

  return {
    playerIds: rotateToFirst(seated.playerIds, lead),
    teams: rotateToFirst(seated.teams, lead),
  };
}

/** This party's teams over `seats`, when the next one is played in teams. */
function carriedTeams(
  game: ChainableGame,
  seats: readonly PlayerId[],
): { format: TeamFormat; teams: number[] } | null {
  const format = formatFor(game.boardgame.teamFormats ?? null, seats.length);

  if (format === null || (game.mode !== "teams" && !format.teamsOnly)) {
    return null;
  }

  const teamOf = new Map(game.players.map(p => [p.playerId, p.team ?? null]));
  const teams = seats.map(id => teamOf.get(id) ?? null);

  if (!teams.includes(null) && teamsAreValid(format, teams as number[])) {
    return { format, teams: teams as number[] };
  }

  return format.teamsOnly
    ? { format, teams: refilledTeams(teams, format.teams) }
    : null;
}

/**
 * How long after a party closes the table still counts as sat at it. Well past
 * the longest gap between two deals of one evening, well short of coming back
 * to a party the next day.
 */
const STILL_AT_THE_TABLE_MS = 60 * 60 * 1000;

/**
 * Whether the party that closed is still the one the table is playing.
 *
 * The offer to deal again lives on the finished party's own screen, and that
 * screen never goes away: reopening a Papayoo from last month lands on it just
 * the same, and dealing from there would have joined the new party to that old
 * evening — « 3ᵉ partie de la soirée » a month later. So the offer hangs on the
 * clock rather than on the screen.
 *
 * Read either side of the hour on purpose: a party is closed by the browser's
 * own clock and read back by that same clock, so a value a moment in the future
 * means the two readings straddled a tick, not that the party is yet to happen.
 * A party recorded away from the app carries the day it was played instead, and
 * falls outside the window on its own.
 */
export function justEnded(endedAt: string | null, now: number): boolean {
  if (endedAt === null) {
    return false;
  }

  const closed = Date.parse(endedAt);

  return (
    Number.isFinite(closed) && Math.abs(now - closed) < STILL_AT_THE_TABLE_MS
  );
}

/**
 * The scenario each extension was set up with, kept as it was. An extension
 * with no scenario to pick contributes nothing, rather than a null the creation
 * would have to filter out again.
 */
function scenarios(
  extensions: ChainableGame["extensions"],
): Record<ExtensionId, ExtensionScenarioId> {
  const chosen: Record<ExtensionId, ExtensionScenarioId> = {};

  for (const extension of extensions) {
    if (extension.scenarioId !== null) {
      chosen[extension.id] = extension.scenarioId;
    }
  }

  return chosen;
}
