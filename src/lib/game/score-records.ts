/**
 * The records a party breaks as it is recorded: a player's own best on the game
 * (`PB`), and the best anyone has ever posted on it (`WR`).
 *
 * Both are read off the parties already in the books, and both are strict: you
 * hold a record by beating the previous one, not by equalling it, and a first
 * party is nobody's record — otherwise everyone would be crowned the first time
 * they sat down. Which end of the scale counts comes from the game itself, so
 * Papayoo's best score is its smallest.
 *
 * Pure: no vendor types, no React, unit-tested.
 */

import type {
  BoardgameId,
  GameId,
  GameListItem,
  PlayerId,
  ScoringSpec,
} from "@/lib/domain";
import { extensionTab } from "./extensions";
import type { ScoreDirection } from "./scoring";
import { winnerDirection } from "./scoring";
import { tracksSpeedRecord } from "./speed-records";
import { splitByMode } from "./team-mode";

/**
 * Whether a single score is worth **crowning** on this game at all. Two things
 * silence it, and only one of them is declared:
 *
 * - the game says so (`trackRecords === false`), where one figure owes more to
 *   the setup or to the draw than to the play — Catan's scenario, Papayoo's and
 *   Odin's hands;
 * - **the game is a race**, where nothing needs declaring. A party that stops
 *   the moment somebody reaches the target ends on that target, give or take the
 *   overshoot of a single lap: every winner posts very nearly the same figure,
 *   so the « best score » would only ever mark who overshot hardest. Worse, the
 *   finish line moves from one party to the next — a race to 10 and a race to 15
 *   are not comparable at all, and a score, unlike the laps, has nowhere to say
 *   which line it was run to. What such a game holds instead is
 *   {@link tracksSpeedRecord}: how few laps it took.
 *
 * It does **not** silence what a game's history says in aggregate — averages,
 * the share of parties finished at nought, the quartile the evening's facts
 * read. Those survive a long run, which is what these games have instead of a
 * record.
 */
export function tracksScoreRecord(scoring: ScoringSpec | null): boolean {
  if (scoring === null || scoring.trackRecords === false) {
    return false;
  }

  return !tracksSpeedRecord(scoring);
}

/** Which record a mark stands for: the player's own best, or the game's. */
export type RecordKind = "personal" | "world";

/** A record the party being recorded has just taken. */
export interface ScoreRecord {
  kind: RecordKind;
  /**
   * The table size the record is held at, for a game whose scores only compare
   * between tables of the same size; `null` when it spans every table.
   */
  playerCount: number | null;
  /** The mark that stood before — what this score had to beat to be one. */
  previous: number;
}

/** A party already in the books, reduced to what a record needs of it. */
export interface PastParty {
  gameId: GameId;
  boardgameId: BoardgameId;
  /**
   * The extensions the party was played with, as one comparable handle
   * ({@link extensionTab}) — empty string for the base game. A score made with
   * an extension does not compare to one made without it: Marins adds points to
   * the board, Océanie moves the nectar. The base game is therefore a basket of
   * its own, not a missing value.
   */
  setup: string;
  players: ReadonlyArray<{ playerId: PlayerId; score: number | null }>;
}

/** A party in the books together with who it crowned. */
export interface FinishedParty extends PastParty {
  winners: readonly PlayerId[];
}

/** The two letters each record is worn as. */
const SIGIL: Readonly<Record<RecordKind, string>> = {
  personal: "PB",
  world: "WR",
};

/** What the reader is told the mark means, on a game that says so. */
const WORDING: Readonly<Record<RecordKind, string>> = {
  personal: "Meilleur score personnel",
  world: "Record du jeu",
};

/** The mark itself: `PB` / `WR`, carrying the table size when it is held at one. */
export function recordLabel(record: ScoreRecord): string {
  return `${SIGIL[record.kind]}${record.playerCount ?? ""}`;
}

/** The mark spelled out, for the games where it is read at one table size. */
export function recordTitle(record: ScoreRecord): string {
  if (record.playerCount === null) {
    return WORDING[record.kind];
  }

  return `${WORDING[record.kind]} à ${record.playerCount} joueurs`;
}

/** Whether `score` takes the record off `best` — strictly, at the game's end. */
function beats(
  score: number,
  best: number,
  direction: ScoreDirection,
): boolean {
  return direction === "highest" ? score > best : score < best;
}

/** The best of the scores posted so far, at the end of the scale that wins. */
function bestOf(scores: number[], direction: ScoreDirection): number {
  return direction === "highest" ? Math.max(...scores) : Math.min(...scores);
}

/**
 * The records each player of the party being recorded has just taken.
 *
 * `history` is every finished party the app knows of; the ones played on
 * another game, **the ones played with other extensions**, and the party itself
 * are dropped here. Excluding it by id is enough to keep the comparison honest:
 * every other party in the books was finished before the one ending now.
 *
 * A player holds no record at all on a game whose scores aren't worth crowning
 * ({@link tracksScoreRecord}), and no player holds one on his first party —
 * there is nothing to beat yet.
 *
 * `PB` and `WR` are not read the same way. A personal best belongs to whoever
 * beat his own, win or lose. The game's record is a single figure the party
 * either took or didn't: it goes to the party's `winners` — several only on a
 * shared victory — and never to a runner-up who happened to clear the old mark
 * on the way past. While the leaders are level and the tie unbroken `winners`
 * is empty, and the mark waits with the victory.
 */
export function scoreRecords({
  scoring,
  boardgameId,
  gameId,
  setup,
  standings,
  winners,
  history,
}: Readonly<{
  scoring: ScoringSpec | null;
  boardgameId: BoardgameId;
  gameId: GameId;
  /** What the party was played with — see {@link PastParty.setup}. */
  setup: string;
  standings: ReadonlyArray<{ playerId: PlayerId; total: number }>;
  /** Who the table crowned, tie-break resolved; empty while a tie stands. */
  winners: readonly PlayerId[];
  history: readonly PastParty[];
}>): Map<PlayerId, ScoreRecord[]> {
  const marks = new Map<PlayerId, ScoreRecord[]>();

  if (scoring === null || !tracksScoreRecord(scoring)) {
    return marks;
  }

  const direction = winnerDirection(scoring.winCondition);
  // On a game whose scale moves with the table, a record is only ever read
  // against tables of the same size — and says so, so « WR4 » can't be mistaken
  // for a figure the whole game answers to.
  const atSize = scoring.playerCountSensitive === true;
  const seats = standings.length;
  const playerCount = atSize ? seats : null;

  const past = history.filter(
    p =>
      p.boardgameId === boardgameId &&
      p.gameId !== gameId &&
      p.setup === setup &&
      (!atSize || p.players.length === seats),
  );
  const everyScore = past.flatMap(p =>
    p.players.map(x => x.score).filter(isScored),
  );
  // The mark to beat, read once: nothing to beat at all on a game nobody has
  // finished yet at this table size.
  const worldBest =
    everyScore.length > 0 ? bestOf(everyScore, direction) : null;
  // The best of the party being recorded: on a cooperative game the whole table
  // wins together, and only the seat that actually posted the figure has taken
  // the record.
  const top = bestOf(
    standings.map(s => s.total),
    direction,
  );

  for (const standing of standings) {
    const own = past.flatMap(p =>
      p.players
        .filter(x => x.playerId === standing.playerId)
        .map(x => x.score)
        .filter(isScored),
    );
    const ownBest = own.length > 0 ? bestOf(own, direction) : null;
    const records: ScoreRecord[] = [];

    if (ownBest !== null && beats(standing.total, ownBest, direction)) {
      records.push({ kind: "personal", playerCount, previous: ownBest });
    }

    if (
      worldBest !== null &&
      winners.includes(standing.playerId) &&
      standing.total === top &&
      beats(standing.total, worldBest, direction)
    ) {
      records.push({ kind: "world", playerCount, previous: worldBest });
    }

    if (records.length > 0) {
      marks.set(standing.playerId, records);
    }
  }

  return marks;
}

/** A seat that was actually scored — an unscored one has nothing to compare. */
function isScored(score: number | null): score is number {
  return score !== null;
}

/** The game's record among a party's marks, whoever of its seats wears it. */
export function worldRecordOf(
  marks: ReadonlyMap<PlayerId, ScoreRecord[]>,
): ScoreRecord | null {
  for (const records of marks.values()) {
    const world = records.find(r => r.kind === "world");

    if (world !== undefined) {
      return world;
    }
  }

  return null;
}

/**
 * The game record each finished party **still holds**, keyed by party.
 *
 * A record is one figure, so one party per game wears it — the one nobody has
 * beaten yet, which is why every party is read against all the others rather
 * than against the ones before it. A party that took the record and lost it
 * since therefore drops the mark: the list answers « which one is the record »,
 * not « which ones were, once ».
 *
 * On a game whose scores only compare between tables of the same size, each
 * size holds its own record, and the mark says which (« WR4 »).
 */
export function recordHolders(
  parties: readonly FinishedParty[],
  scorings: ReadonlyMap<BoardgameId, ScoringSpec | null>,
): Map<GameId, ScoreRecord> {
  const holders = new Map<GameId, ScoreRecord>();

  for (const party of parties) {
    const standings = scoredStandings(party.players);

    if (standings !== null) {
      const world = worldRecordOf(
        scoreRecords({
          scoring: scorings.get(party.boardgameId) ?? null,
          boardgameId: party.boardgameId,
          gameId: party.gameId,
          setup: party.setup,
          standings,
          winners: party.winners,
          history: parties,
        }),
      );

      if (world !== null) {
        holders.set(party.gameId, world);
      }
    }
  }

  return holders;
}

/**
 * A party's seats as standings — `null` as soon as one was left unscored. Read
 * as a zero, a missing score would take the record outright on a game where the
 * smallest total wins; and a half-filled party is not a performance anyway.
 */
function scoredStandings(
  players: PastParty["players"],
): Array<{ playerId: PlayerId; total: number }> | null {
  const standings: Array<{ playerId: PlayerId; total: number }> = [];

  for (const player of players) {
    if (player.score === null) {
      return null;
    }

    standings.push({ playerId: player.playerId, total: player.score });
  }

  return standings;
}

/**
 * The finished games of the list, reduced to what a record needs of them. A
 * party played in teams is left out: it holds no individual record.
 */
export function finishedParties(
  games: readonly GameListItem[],
): FinishedParty[] {
  return splitByMode([...games]).individual.map(game => ({
    gameId: game.id,
    boardgameId: game.boardgameId,
    setup: extensionTab(game.extensions),
    players: game.players.map(p => ({ playerId: p.id, score: p.score })),
    winners: game.players.filter(p => p.isWinner).map(p => p.id),
  }));
}
