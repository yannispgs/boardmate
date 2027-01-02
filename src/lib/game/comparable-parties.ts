/**
 * Which parties of the past a party is read against.
 *
 * One rule, shared by every bar on the end-of-game screen: the time tiles of
 * « La partie » and the phase legend both draw a level, and two levels drawn on
 * two different baskets would be two answers to the same question. The scores
 * ask a different question of the same parties, so their basket differs in what
 * it requires of a party and in nothing else.
 *
 * Pure: no vendor types, unit-tested.
 */

import type {
  BoardgameId,
  GameId,
  GameStatsRecord,
  PopulatedGame,
} from "@/lib/domain";
import { extensionTab, playedExtensions } from "./extensions";

/** The whole of tonight the rule reads — deliberately not the game itself. */
export interface PartyIdentity {
  id: GameId;
  boardgameId: BoardgameId;
  /** How many sat at the table. */
  playerCount: number;
  /**
   * Whether this game's figures really move with the table size
   * (`playerCountSensitive`), and the comparison should therefore narrow to it.
   */
  atTableSize: boolean;
}

/** Tonight as the score basket reads it. */
export interface ScorePartyIdentity extends PartyIdentity {
  /**
   * The extensions tonight was played with, as one comparable handle
   * ({@link extensionTab}): a score made with one does not compare to a score
   * made without.
   */
  setup: string;
}

/** Tonight, reduced to what the two baskets read of it. */
export function partyIdentityOf(
  game: Readonly<
    Pick<
      PopulatedGame,
      "id" | "boardgameId" | "players" | "boardgame" | "extensions"
    >
  >,
): ScorePartyIdentity {
  return {
    id: game.id,
    boardgameId: game.boardgameId,
    playerCount: game.players.length,
    // A game whose length depends on the table is only compared at its size.
    atTableSize:
      game.boardgame.scoring?.playerCountSensitive === true ||
      Object.keys(game.boardgame.roundLimitByPlayers).length > 0,
    setup: extensionTab(playedExtensions(game.extensions)),
  };
}

/**
 * The scores of a table, or `null` when they cannot be read as one: a seat left
 * unscored (read as a zero, it would be the lowest score ever) or nobody to
 * spread them against.
 */
export function tableScores(
  players: ReadonlyArray<Readonly<{ score: number | null }>>,
): number[] | null {
  const scores = players.flatMap(p => {
    return p.score === null ? [] : [p.score];
  });

  return scores.length >= 2 && scores.length === players.length ? scores : null;
}

/** The common half of both baskets: another party of the game, table allowing. */
function sameGame(record: GameStatsRecord, party: PartyIdentity): boolean {
  return (
    record.boardgameId === party.boardgameId &&
    record.gameId !== party.id &&
    (!party.atTableSize || record.players.length === party.playerCount)
  );
}

/**
 * Whether a recorded party can answer a question about time at all — whether it
 * left either of the two trails the figures are divided from: a turn log, or
 * the phase rows that bank the minutes the log never sees.
 *
 * A party with neither is not a party that was quick. Every figure it can
 * produce comes back **0** — and that is provable without knowing the game's
 * phases, which is why the test can live here: with no turns and no phase rows
 * there is nothing for {@link ./party-figures.partyFigures} to sum, whatever it
 * is asked to sum it over.
 *
 * Those zeros are what emptied the bars. `gauge()` scales a figure between the
 * basket's lowest and its highest, so a single keyed-in party pins the low end
 * at 0 for every other evening — and on the keyed-in party itself the value
 * *is* the low end, so its own bars come back empty. The table read that as the
 * app being broken, which it had every reason to: an empty bar means « la plus
 * courte de toutes », and the app was saying it about a party it had never
 * watched.
 *
 * See {@link ./party-figures.wasTimed}, the same question asked of tonight.
 */
function timed(record: GameStatsRecord): boolean {
  return record.turns.length > 0 || (record.phaseTimes?.length ?? 0) > 0;
}

/**
 * The parties tonight is read against: the same game, tonight left out, the
 * ones that were actually timed, and — on a game whose figures really move with
 * the table — the same table size.
 *
 * The size is only applied where the game says it counts, the same flag the
 * records and the player recaps read. Narrowing everywhere looked right and was
 * mostly a way of emptying the panel: on a real history, five parties out of six
 * had **nobody** to be compared with at their own table size, so the bars simply
 * never appeared. A game the flag leaves out is one whose scale barely moves
 * with the seat count, and there the wider basket is both fuller and no less
 * honest.
 *
 * Dropping the untimed parties **shrinks** the basket, which the paragraph above
 * spends its length warning against — the difference is that those parties were
 * never references. A basket narrowed by table size loses evenings that have an
 * answer and simply give it about a different table; a basket holding a keyed-in
 * party keeps something with no answer at all and lets it set the scale.
 */
export function comparableParties(
  records: readonly GameStatsRecord[],
  party: PartyIdentity,
): GameStatsRecord[] {
  return records.filter(r => {
    return sameGame(r, party) && timed(r);
  });
}

/**
 * The scores of each party tonight's are read against: the same game, tonight
 * left out, the same extensions, the same table size where it counts — and
 * every seat scored.
 *
 * ⚠️ Untimed parties are **kept**, unlike in {@link comparableParties}: one
 * keyed in after the fact has no duration but very real scores, and such
 * parties are most of the history.
 */
export function comparableScores(
  records: readonly GameStatsRecord[],
  party: ScorePartyIdentity,
): number[][] {
  return records.flatMap(r => {
    if (
      !sameGame(r, party) ||
      extensionTab(r.extensions ?? []) !== party.setup
    ) {
      return [];
    }

    const scores = tableScores(r.players);

    return scores === null ? [] : [scores];
  });
}
