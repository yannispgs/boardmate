import type {
  GameStage,
  GameTurn,
  GameTurnId,
  PhaseTime,
  PopulatedGame,
  StageSpec,
} from "@/lib/domain";

import { offTurnSeconds, turnPhase } from "./phase-stats";
import { playedInOne, stagePosition } from "./stage";

/**
 * Correcting a finished party's time, after a slip at the table: a turn nobody
 * closed while the players went for dinner, a party typed in on the wrong day.
 *
 * Nothing stores a party's length. « Temps de jeu » is the turns' seconds plus
 * the phases played outside them, and every figure — each player's time, the
 * average turn, the speed records — is read off the same rows. So the
 * correction rewrites those rows, and everything else follows on its own.
 */

/** What a party's time is read off: its turns, its phases, and its game's. */
export type PartyTime = Pick<
  PopulatedGame,
  "turns" | "phaseTimes" | "boardgame"
>;

/** A turn's new length, with the overtime that goes with it. */
export interface RetimedTurn {
  id: GameTurnId;
  durationS: number;
  overtimeS: number;
}

/** What a time correction writes: only the rows that change. */
export interface TimeCorrection {
  turns: RetimedTurn[];
  phases: PhaseTime[];
}

/** The three dates of a party, as ISO 8601 strings. */
export interface PartyDates {
  startedAt: string;
  playStartedAt: string | null;
  endedAt: string | null;
}

/**
 * Whether a party's time can be corrected at all: only one that recorded its
 * turns. A party added after the fact has no length to correct.
 */
export function timeCorrectable(game: Pick<PopulatedGame, "turns">): boolean {
  return game.turns.length > 0;
}

/** « Temps de jeu », as the party screen reads it. */
export function partyPlayTime(game: PartyTime): number {
  return (
    game.turns.reduce((sum, t) => sum + t.durationS, 0) +
    offTurnSeconds(game.phaseTimes, game.boardgame.phases)
  );
}

/**
 * A turn given a new length. The overtime is the part past the time allotted:
 * time taken off comes off it first, and time added only lengthens it when the
 * turn had already run over — otherwise nothing says where the allotment ended.
 */
export function retimedTurn(
  turn: Pick<GameTurn, "id" | "durationS" | "overtimeS">,
  durationS: number,
): RetimedTurn {
  const length = Math.max(0, Math.round(durationS));
  const overtimeS =
    turn.overtimeS > 0
      ? Math.min(length, Math.max(0, turn.overtimeS + length - turn.durationS))
      : 0;

  return { id: turn.id, durationS: length, overtimeS };
}

/**
 * The correction of some turns, each to the length typed for it. The phase the
 * turns were played in banks their seconds too, so its row for the turn's
 * generation moves by the same amount.
 */
export function correctTurns(
  game: PartyTime,
  lengths: ReadonlyMap<GameTurnId, number>,
): TimeCorrection {
  const turns = game.turns.flatMap(t => {
    const length = lengths.get(t.id);
    const next = length === undefined ? null : retimedTurn(t, length);

    return next === null || next.durationS === t.durationS
      ? []
      : [{ turn: t, next }];
  });

  const turnKey = turnPhase(game.boardgame.phases)?.key;
  const phases = game.phaseTimes.flatMap(p => {
    if (p.phaseKey !== turnKey) {
      return [];
    }

    const moved = turns
      .filter(({ turn }) => (turn.stage ?? 1) === p.stage)
      .reduce(
        (sum, { turn, next }) => sum + next.durationS - turn.durationS,
        0,
      );

    return moved === 0
      ? []
      : [{ ...p, durationS: Math.max(0, p.durationS + moved) }];
  });

  return { turns: turns.map(({ next }) => next), phases };
}

/**
 * The correction that brings « Temps de jeu » to the total typed: every turn and
 * every phase stretched or shrunk by the same factor, so the party keeps its
 * shape — who was slow stays slow. Rounded to the second, the remainder going to
 * the longest turn so the total lands exactly.
 */
export function correctTotal(game: PartyTime, totalS: number): TimeCorrection {
  const before = partyPlayTime(game);
  const target = Math.max(0, Math.round(totalS));

  if (game.turns.length === 0 || before === 0 || target === before) {
    return { turns: [], phases: [] };
  }

  const factor = target / before;
  const turnKey = turnPhase(game.boardgame.phases)?.key;
  const lengths = game.turns.map(t => Math.round(t.durationS * factor));
  // The turn phase's rows hold the turns' seconds again: they follow the
  // turns below rather than being stretched a second time.
  // A game that no longer declares phases reads none of its old rows into
  // « Temps de jeu » (see offTurnSeconds): they are left as they are.
  const offTurn = game.phaseTimes
    .filter(p => game.boardgame.phases !== null && p.phaseKey !== turnKey)
    .map(p => ({ before: p, durationS: Math.round(p.durationS * factor) }));
  const counted =
    lengths.reduce((sum, s) => sum + s, 0) +
    offTurn.reduce((sum, p) => sum + p.durationS, 0);
  const longest = lengths.indexOf(Math.max(...lengths));

  const turnLengths = new Map(
    game.turns.map((t, i) => [
      t.id,
      i === longest
        ? Math.max(0, Math.round(t.durationS * factor) + target - counted)
        : Math.round(t.durationS * factor),
    ]),
  );
  const turnPart = correctTurns(game, turnLengths);
  const offTurnPart = offTurn
    .filter(p => p.durationS !== p.before.durationS)
    .map(p => ({ ...p.before, durationS: p.durationS }));

  return {
    turns: turnPart.turns,
    phases: [...turnPart.phases, ...offTurnPart],
  };
}

/**
 * A party moved to another start. The end and the launch move by the same
 * amount, so the party keeps its length — and its place in the evening it was
 * chained into, which the session alone records.
 */
export function shiftedDates(game: PartyDates, startedAt: Date): PartyDates {
  const delta = startedAt.getTime() - new Date(game.startedAt).getTime();
  const shift = (iso: string | null) =>
    iso === null
      ? null
      : new Date(new Date(iso).getTime() + delta).toISOString();

  return {
    startedAt: startedAt.toISOString(),
    playStartedAt: shift(game.playStartedAt),
    endedAt: shift(game.endedAt),
  };
}

/**
 * A length typed as the screens show it — `m:ss` or `h:mm:ss` — in seconds.
 * Null when it reads as neither: a bare number is refused, since « 30 » could
 * as well be seconds as minutes, and a guess here would make the very slip
 * the correction is for.
 */
export function parseClock(text: string): number | null {
  const parts = text.trim().split(":");

  if (
    parts.length < 2 ||
    parts.length > 3 ||
    parts.some(p => !/^\d+$/.test(p))
  ) {
    return null;
  }

  const numbers = parts.map(Number);

  if (numbers.slice(1).some(n => n >= 60)) {
    return null;
  }

  return numbers.reduce((sum, n) => sum * 60 + n, 0);
}

/** An instant as a `datetime-local` input holds it: the reader's own time. */
export function localInputOf(iso: string): string {
  const at = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");

  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}T${pad(at.getHours())}:${pad(at.getMinutes())}`;
}

/**
 * Where a turn stands in the party, as the play screen named it at the time: «
 * Tour 7 », « Génération 4 » on Terraforming Mars, « Manche 3 · Tour 2 » on a
 * game played to a calendar — so the turn left running is found under the name
 * the table remembers it by. A turn's `round` counts laps of the table from the
 * start, which only a game in plain laps (or played as one generation) shows.
 */
export function turnPlace(
  turn: Pick<GameTurn, "round" | "stage">,
  stages: StageSpec | null,
  calendar: readonly GameStage[],
): string {
  if (stages === null) {
    return `Tour ${turn.round}`;
  }

  if (playedInOne(stages)) {
    return `${stages.label} ${turn.round}`;
  }

  if (stages.advance !== "schedule") {
    return `${stages.label} ${turn.stage ?? 1}`;
  }

  const at = stagePosition(
    turn.round,
    calendar.map(s => s.turns),
  );

  return `${stages.label} ${at.stage} · Tour ${at.round}`;
}
