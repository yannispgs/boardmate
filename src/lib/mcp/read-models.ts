/**
 * What the Claude connector answers with: the app's records, flattened into
 * plain objects a language model reads well — names rather than ids where a
 * name is what a person asks about, minutes rather than seconds, no field that
 * only the screens need.
 *
 * Pure: the tools in `./tools` fetch, these shape. Read-only by construction,
 * since there is nothing here to write with.
 */
import type { Boardgame } from "@/lib/domain/boardgame";
import type {
  GameListItem,
  GameStatsRecord,
  PopulatedGame,
} from "@/lib/domain/game";
import type { Player } from "@/lib/domain/player";
import { normalizeSearch, searchByName } from "@/lib/game/player-search";

/** Minutes, to one decimal: what a duration is asked in. */
function minutes(seconds: number): number {
  return Math.round(seconds / 6) / 10;
}

function average(values: number[]): number | null {
  if (values.length === 0) {
    return null;
  }

  return (
    Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10
  );
}

/**
 * The one item a name or id points at. An exact id or name wins; otherwise a
 * single partial match does. Several partial matches, or none, are an error
 * that lists what was found, so the model can ask or retry.
 */
export function resolveByName<T extends { id: string; name: string }>(
  items: T[],
  query: string,
  what: string,
): T {
  const byId = items.find(item => item.id === query);

  if (byId) {
    return byId;
  }

  const exact = items.filter(
    item => normalizeSearch(item.name) === normalizeSearch(query.trim()),
  );

  if (exact.length === 1) {
    return exact[0];
  }

  const partial = exact.length > 1 ? exact : searchByName(items, query);

  if (partial.length === 1) {
    return partial[0];
  }

  if (partial.length === 0) {
    throw new Error(`Aucun ${what} ne correspond à « ${query} ».`);
  }

  const names = partial.map(item => item.name).join(", ");

  throw new Error(
    `Plusieurs ${what}s correspondent à « ${query} » : ${names}.`,
  );
}

/** The parties of `records` a given player sat at. */
function partiesOf(records: GameStatsRecord[], playerId: string) {
  return records.flatMap(record => {
    const seat = record.players.find(p => p.playerId === playerId);

    return seat ? [{ record, seat }] : [];
  });
}

/** Total time the table spent on turns — the party's playing time. */
function playingSeconds(record: GameStatsRecord): number {
  return record.turns.reduce((sum, turn) => sum + turn.durationS, 0);
}

export function boardgameSummary(
  boardgame: Boardgame,
  records: GameStatsRecord[],
) {
  return {
    id: boardgame.id,
    name: boardgame.name,
    kind: boardgame.kind,
    minPlayers: boardgame.minPlayers,
    maxPlayers: boardgame.maxPlayers,
    endedParties: records.filter(r => r.boardgameId === boardgame.id).length,
  };
}

export function playerSummary(player: Player, records: GameStatsRecord[]) {
  const parties = partiesOf(records, player.id);

  return {
    id: player.id,
    name: player.name,
    active: player.isActive,
    endedParties: parties.length,
    wins: parties.filter(({ seat }) => seat.isWinner).length,
  };
}

export function gameSummary(
  game: GameListItem,
  boardgameNames: ReadonlyMap<string, string>,
) {
  return {
    id: game.id,
    boardgame: boardgameNames.get(game.boardgameId) ?? null,
    status: game.status,
    startedAt: game.startedAt,
    endedAt: game.endedAt,
    extensions: game.extensions.map(e => e.name),
    players: game.players.map(p => ({
      name: p.name,
      score: p.score,
      winner: p.isWinner,
    })),
  };
}

/** One party in full: who sat where, the points and their detail, the turns. */
export function gameDetail(game: PopulatedGame) {
  const names = new Map(game.players.map(p => [p.playerId, p.player.name]));

  return {
    id: game.id,
    boardgame: game.boardgame.name,
    status: game.status,
    startedAt: game.startedAt,
    endedAt: game.endedAt,
    laps: game.round,
    extensions: game.extensions.map(e => e.name),
    winThreshold: game.winThreshold,
    tieBreak: game.tieBreak,
    players: [...game.players]
      .sort((a, b) => a.seatOrder - b.seatOrder)
      .map(p => {
        const turns = game.turns.filter(t => t.playerId === p.playerId);

        return {
          name: p.player.name,
          seat: p.seatOrder + 1,
          score: p.score,
          scoreBreakdown: p.scoreBreakdown,
          winner: p.isWinner,
          turns: turns.length,
          playingMinutes: minutes(turns.reduce((s, t) => s + t.durationS, 0)),
          averageTurnSeconds: average(turns.map(t => t.durationS)),
        };
      }),
    currentPlayer: game.currentPlayerId
      ? (names.get(game.currentPlayerId) ?? null)
      : null,
  };
}

/** A player's record, overall and game by game. */
export function playerStats(player: Player, records: GameStatsRecord[]) {
  const parties = partiesOf(records, player.id);
  const byGame = new Map<string, typeof parties>();

  for (const party of parties) {
    const list = byGame.get(party.record.boardgameName) ?? [];
    list.push(party);
    byGame.set(party.record.boardgameName, list);
  }

  const wins = parties.filter(({ seat }) => seat.isWinner).length;

  return {
    player: player.name,
    endedParties: parties.length,
    wins,
    winRate: parties.length ? Math.round((wins / parties.length) * 100) : null,
    byBoardgame: [...byGame.entries()]
      .map(([boardgame, list]) => {
        const scores = list.flatMap(({ seat }) =>
          seat.score === null ? [] : [seat.score],
        );
        const turns = list.flatMap(({ record }) =>
          record.turns.filter(t => t.playerId === player.id),
        );

        return {
          boardgame,
          parties: list.length,
          wins: list.filter(({ seat }) => seat.isWinner).length,
          bestScore: scores.length ? Math.max(...scores) : null,
          averageScore: average(scores),
          averageTurnSeconds: average(turns.map(t => t.durationS)),
          lastPlayedAt:
            list
              .map(({ record }) => record.endedAt)
              .filter((d): d is string => d !== null)
              .sort()
              .at(-1) ?? null,
        };
      })
      .sort((a, b) => b.parties - a.parties),
  };
}

/** A game's record: how long it runs, its best scores, who wins it. */
export function boardgameStats(
  boardgame: Boardgame,
  records: GameStatsRecord[],
) {
  const parties = records.filter(r => r.boardgameId === boardgame.id);
  const seats = parties.flatMap(record =>
    record.players.map(seat => ({ record, seat })),
  );
  const scored = seats
    .filter(({ seat }) => seat.score !== null)
    .sort((a, b) => Number(b.seat.score) - Number(a.seat.score));
  const byPlayer = new Map<string, { parties: number; wins: number }>();

  for (const { seat } of seats) {
    const tally = byPlayer.get(seat.name) ?? { parties: 0, wins: 0 };
    tally.parties += 1;
    tally.wins += seat.isWinner ? 1 : 0;
    byPlayer.set(seat.name, tally);
  }

  return {
    boardgame: boardgame.name,
    endedParties: parties.length,
    averagePlayingMinutes: average(
      parties.map(r => minutes(playingSeconds(r))),
    ),
    averageWinningScore: average(
      seats.flatMap(({ seat }) =>
        seat.isWinner && seat.score !== null ? [seat.score] : [],
      ),
    ),
    bestScores: scored.slice(0, 5).map(({ record, seat }) => ({
      player: seat.name,
      score: seat.score,
      endedAt: record.endedAt,
    })),
    players: [...byPlayer.entries()]
      .map(([name, tally]) => ({ name, ...tally }))
      .sort((a, b) => b.wins - a.wins || b.parties - a.parties),
  };
}
