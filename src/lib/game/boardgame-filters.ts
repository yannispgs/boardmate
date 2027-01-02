/**
 * Finding a game on the shelf: which ones suit tonight's table (a name, a
 * player count, a length, a way of playing) and in which order to show them.
 * Both read the group's own history beside the game's sheet.
 *
 * Pure: no vendor types, unit-tested.
 */

import type {
  Boardgame,
  BoardgameId,
  GameStatsRecord,
  PhaseSpec,
} from "@/lib/domain";
import { partyFigures } from "./party-figures";
import { offTurnSeconds } from "./phase-stats";
import { matchesSearch } from "./player-search";
import { formatFor, playsOnlyInTeams } from "./team-mode";

/** Under half an hour, half an hour to an hour, over an hour. */
export type DurationRange = "short" | "medium" | "long";

/** Everyone for himself, in teams or camps, or all together against the game. */
export type PlayStyle = "solo" | "teams" | "coop";

export type BoardgameSort =
  "name" | "mostPlayed" | "recentlyPlayed" | "longestUnplayed";

/** The criteria a list of games is narrowed by; `null` asks nothing. */
export interface BoardgameFilter {
  /** How many sit at the table tonight. */
  playerCount: number | null;
  duration: DurationRange | null;
  style: PlayStyle | null;
}

export const NO_BOARDGAME_FILTER: BoardgameFilter = {
  playerCount: null,
  duration: null,
  style: null,
};

/** A game with what the group's finished parties say of it. */
export interface BoardgameEntry {
  boardgame: Boardgame;
  /**
   * Minutes a party lasts: the median of the group's timed parties, else what
   * the game's sheet says, `null` when neither knows.
   */
  durationMin: number | null;
  /** Finished parties, in teams or not. */
  plays: number;
  /** When the latest of them ended, ISO 8601; `null` for never played. */
  lastPlayedAt: string | null;
}

const SHORT_BELOW_MIN = 30;
const LONG_ABOVE_MIN = 60;
/** Below it, a party was opened to write its scores down, not played. */
const PLAYED_FROM_S = 60;

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);

  if (sorted.length % 2 === 1) {
    return sorted[middle];
  }

  return (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * Seconds a party was played for, its turns and the phases outside them; 0 for
 * one that recorded no time, such as a party added after the fact.
 */
function playSeconds(
  record: GameStatsRecord,
  phases: PhaseSpec[] | null,
): number {
  const offTurnS = offTurnSeconds(record.phaseTimes ?? [], phases);

  return partyFigures(record.turns, offTurnS).playTime;
}

function measuredMinutes(
  records: readonly GameStatsRecord[],
  phases: PhaseSpec[] | null,
): number | null {
  const timed = records
    .map(r => playSeconds(r, phases))
    .filter(s => s >= PLAYED_FROM_S);

  if (timed.length === 0) {
    return null;
  }

  return Math.round(median(timed) / 60);
}

function latestEnd(records: readonly GameStatsRecord[]): string | null {
  return records.reduce<string | null>((latest, { endedAt }) => {
    if (
      endedAt === null ||
      (latest !== null && Date.parse(latest) >= Date.parse(endedAt))
    ) {
      return latest;
    }

    return endedAt;
  }, null);
}

/**
 * Whether the group's history is there to read. While it is not — loading,
 * failed, or not this account's to see, which comes back as an empty list and
 * no error — nothing may claim a game was never played.
 */
export function historyKnown({
  allowed,
  loading,
  failed,
  parties,
}: Readonly<{
  allowed: boolean;
  loading: boolean;
  failed: boolean;
  /** Finished parties in hand, a failed refresh keeping the former ones. */
  parties: number;
}>): boolean {
  return allowed && !loading && (!failed || parties > 0);
}

/** Each game beside its history, read off every finished party given. */
export function boardgameEntries(
  boardgames: readonly Boardgame[],
  records: readonly GameStatsRecord[],
): BoardgameEntry[] {
  const byGame = new Map<BoardgameId, GameStatsRecord[]>();

  for (const record of records) {
    const parties = byGame.get(record.boardgameId) ?? [];

    parties.push(record);
    byGame.set(record.boardgameId, parties);
  }

  return boardgames.map(boardgame => {
    const parties = byGame.get(boardgame.id) ?? [];

    return {
      boardgame,
      durationMin:
        measuredMinutes(parties, boardgame.phases) ?? boardgame.avgDurationMin,
      plays: parties.length,
      lastPlayedAt: latestEnd(parties),
    };
  });
}

/** Whether the box allows `count` players; a missing bound limits nothing. */
function seats(game: Boardgame, count: number): boolean {
  return (
    (game.minPlayers === null || count >= game.minPlayers) &&
    (game.maxPlayers === null || count <= game.maxPlayers)
  );
}

/**
 * Whether the game can be played this way — at `count` players when the table
 * is known, since a game may offer teams at some sizes only. A game won by a
 * camp (Cerbère) is played in teams, drawn along the way. A hybrid one runs as a
 * competitive one: its kind only describes it.
 */
function playedAs(
  game: Boardgame,
  style: PlayStyle,
  count: number | null,
): boolean {
  if (game.kind === "cooperative" || style === "coop") {
    return game.kind === "cooperative" && style === "coop";
  }

  if (game.endCamps !== null) {
    return style === "teams";
  }

  const format = count === null ? null : formatFor(game.teamFormats, count);

  if (style === "teams") {
    return count === null
      ? (game.teamFormats?.length ?? 0) > 0
      : format !== null;
  }

  return count === null ? !playsOnlyInTeams(game) : !format?.teamsOnly;
}

function inRange(minutes: number, range: DurationRange): boolean {
  if (range === "short") {
    return minutes < SHORT_BELOW_MIN;
  }

  if (range === "long") {
    return minutes > LONG_ABOVE_MIN;
  }

  return minutes >= SHORT_BELOW_MIN && minutes <= LONG_ABOVE_MIN;
}

/** Every criterion but the duration, which needs the unknown ones counted. */
function matchesTable(
  { boardgame }: BoardgameEntry,
  { playerCount, style }: BoardgameFilter,
  query: string,
): boolean {
  return (
    matchesSearch(boardgame.name, query) &&
    (playerCount === null || seats(boardgame, playerCount)) &&
    (style === null || playedAs(boardgame, style, playerCount))
  );
}

/**
 * The games matching the name searched and the criteria, with the count of
 * those a duration filter hides only because their length is unknown.
 */
export function filterBoardgames(
  entries: readonly BoardgameEntry[],
  filter: BoardgameFilter,
  query = "",
): { shown: BoardgameEntry[]; unknownDuration: number } {
  const matching = entries.filter(e => matchesTable(e, filter, query));
  const { duration } = filter;

  if (duration === null) {
    return { shown: matching, unknownDuration: 0 };
  }

  return {
    shown: matching.filter(
      e => e.durationMin !== null && inRange(e.durationMin, duration),
    ),
    unknownDuration: matching.filter(e => e.durationMin === null).length,
  };
}

function byName(a: BoardgameEntry, b: BoardgameEntry): number {
  return a.boardgame.name.localeCompare(b.boardgame.name, "fr");
}

/** When a game was last played; "never" counts as the oldest of all. */
function lastPlayedTime({ lastPlayedAt }: BoardgameEntry): number {
  return lastPlayedAt === null ? 0 : Date.parse(lastPlayedAt);
}

const ORDERS: Record<
  BoardgameSort,
  (a: BoardgameEntry, b: BoardgameEntry) => number
> = {
  name: () => 0,
  mostPlayed: (a, b) => b.plays - a.plays,
  recentlyPlayed: (a, b) => lastPlayedTime(b) - lastPlayedTime(a),
  longestUnplayed: (a, b) => lastPlayedTime(a) - lastPlayedTime(b),
};

/** The games in the order asked for, level ones by name. */
export function sortBoardgames(
  entries: readonly BoardgameEntry[],
  sort: BoardgameSort,
): BoardgameEntry[] {
  return [...entries].sort((a, b) => ORDERS[sort](a, b) || byName(a, b));
}

/** How many criteria are on — what the folded filter button shows. */
export function activeBoardgameFilterCount(filter: BoardgameFilter): number {
  return Object.values(filter).filter(value => value !== null).length;
}

/** The table sizes worth offering: those at least one game can be played at. */
export function playerCountChoices(boardgames: readonly Boardgame[]): number[] {
  const bounds = boardgames
    .flatMap(b => [b.minPlayers, b.maxPlayers])
    .filter(n => n !== null);
  const highest = Math.max(0, ...bounds);

  return Array.from({ length: highest }, (_, i) => i + 1).filter(count =>
    boardgames.some(b => seats(b, count)),
  );
}
