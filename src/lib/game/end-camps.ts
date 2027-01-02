/**
 * A party won by a camp rather than by a player (Cerbère): what the table is
 * asked, who that makes the winners, and how the end screen tells it. All of it
 * read off the boardgame's `EndCampsSpec`, no game being named here.
 *
 * Pure: no React, no vendor types, unit-tested.
 */
import type {
  EndCamp,
  EndCampsSpec,
  EndFate,
  GamePlayer,
  PlayerId,
} from "@/lib/domain";

/** What the table has answered so far. */
export interface CampsEntry {
  /** The camp that won, by its key. */
  camp: string | null;
  /** Each player's fate, by its key; a player not asked yet is absent. */
  fates: Record<string, string>;
}

export const BLANK_CAMPS: CampsEntry = { camp: null, fates: {} };

/** The fates a player can have met, once `camp` has won. None before that. */
export function offeredFates(
  spec: EndCampsSpec,
  camp: string | null,
): EndFate[] {
  if (!spec.camps.some(c => c.key === camp)) {
    return [];
  }

  return spec.fates.filter(f => !f.onlyIfWon || f.camp === camp);
}

/**
 * The same answers under another winning camp: a fate it does not offer goes,
 * the others stay, so a slip on the first question is not paid for twice.
 */
export function withCamp(
  spec: EndCampsSpec,
  entry: CampsEntry,
  camp: string,
): CampsEntry {
  const offered = new Set(offeredFates(spec, camp).map(f => f.key));

  return {
    camp,
    fates: Object.fromEntries(
      Object.entries(entry.fates).filter(([, fate]) => offered.has(fate)),
    ),
  };
}

/** What the answers come to. */
export interface CampsResult {
  /** The players whose fate belongs to the winning camp, in seat order. */
  winners: PlayerId[];
  /** Everybody's fate, in seat order; those not asked yet are left out. */
  fates: Array<{ playerId: PlayerId; fate: string }>;
  /** The party can be recorded on these answers. */
  complete: boolean;
  /**
   * What to tell the table about a winning camp left empty once everybody has
   * a fate: what is missing, or that nobody wins. Null the rest of the time.
   */
  note: string | null;
}

/** What to say of a winning camp nobody is in. */
function emptyCampNote(camp: EndCamp): string {
  return camp.mayBeEmpty
    ? "Personne dans le camp vainqueur : toute la table perd."
    : "Il faut au moins un joueur dans le camp vainqueur.";
}

/** Reads the answers for the players at the table, whatever else they hold. */
export function readCamps(
  spec: EndCampsSpec,
  entry: CampsEntry,
  playerIds: readonly PlayerId[],
): CampsResult {
  const camp = spec.camps.find(c => c.key === entry.camp);
  const offered = offeredFates(spec, entry.camp);
  const seats = playerIds.flatMap(playerId => {
    const fate = offered.find(f => f.key === entry.fates[playerId]);

    return fate === undefined ? [] : [{ playerId, fate }];
  });
  const winners = seats
    .filter(s => s.fate.camp === entry.camp)
    .map(s => s.playerId);
  const answered = camp !== undefined && seats.length === playerIds.length;
  const empty = answered && winners.length === 0;

  return {
    winners,
    fates: seats.map(s => ({ playerId: s.playerId, fate: s.fate.key })),
    complete: answered && (!empty || camp.mayBeEmpty === true),
    note: empty ? emptyCampNote(camp) : null,
  };
}

/** What a recorded fate is called, null when there is none. */
export function fateLabel(
  spec: EndCampsSpec,
  fate: string | null | undefined,
): string | null {
  return spec.fates.find(f => f.key === fate)?.label ?? null;
}

/** A finished party as the end screen tells it. */
export interface CampOutcome {
  /** « Victoire des Cerbères ». */
  title: string;
  /** One text per player teased, their name in it. */
  teases: string[];
  /** Who met which fate, in the order the game lists them; empty ones left out. */
  fates: Array<{ key: string; label: string; names: string[] }>;
}

/**
 * Whether a finished party was lost by the whole table: a camp won it with
 * nobody in it. Said of the games won by a camp alone, where having no winner
 * is an outcome; anywhere else it only means none was recorded.
 */
export function lostByAll(
  spec: EndCampsSpec | null | undefined,
  players: ReadonlyArray<{ isWinner: boolean }>,
): boolean {
  return Boolean(spec) && !players.some(p => p.isWinner);
}

type EndedSeat = Pick<GamePlayer, "isWinner" | "endFate"> & {
  player: { name: string };
};

/**
 * The camp a finished party was won by: the winners' own — or, when nobody won
 * at all, the one that can win empty.
 */
function winningCamp(
  spec: EndCampsSpec,
  seats: readonly EndedSeat[],
): EndCamp | undefined {
  const winner = seats.find(s => s.isWinner);

  if (winner === undefined) {
    return spec.camps.find(c => c.mayBeEmpty);
  }

  const fate = spec.fates.find(f => f.key === winner.endFate);

  return spec.camps.find(c => c.key === fate?.camp);
}

/** A number that never changes for a given text, spread over all of them. */
function stableNumber(text: string): number {
  return [...text].reduce(
    (hash, letter) => (hash * 31 + Number(letter.codePointAt(0))) % 1_000_003,
    7,
  );
}

/**
 * How the end screen tells this party, or null when it holds no fate: a game
 * without camps, or a party ended by an app that did not ask.
 *
 * The text a player is teased with is drawn from the party's id, so it stays
 * the same on every phone and every visit; two players teased at the same table
 * get two different ones, as long as there are enough.
 */
export function campOutcome(
  spec: EndCampsSpec | null,
  gameId: string,
  seats: readonly EndedSeat[],
): CampOutcome | null {
  if (spec === null || !seats.every(s => fateLabel(spec, s.endFate))) {
    return null;
  }

  const camp = winningCamp(spec, seats);

  if (camp === undefined) {
    return null;
  }

  const fates = spec.fates.map(fate => ({
    ...fate,
    names: seats.filter(s => s.endFate === fate.key).map(s => s.player.name),
  }));
  const first = stableNumber(gameId);

  return {
    title: camp.title,
    teases: fates.flatMap(({ teases = [], names }) =>
      teases.length === 0
        ? []
        : names.map((name, i) =>
            teases[(first + i) % teases.length].replaceAll(
              "{name}",
              () => name,
            ),
          ),
    ),
    fates: fates
      .filter(f => f.names.length > 0)
      .map(({ key, label, names }) => ({ key, label, names })),
  };
}
