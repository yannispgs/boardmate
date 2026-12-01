/**
 * The most a single manche gave or cost anyone in a party — the biggest drop
 * on Luz, the heaviest manche on a shedding game — and **everyone** who took
 * it, not just the first one met.
 *
 * A mark most of the table shares singles nobody out: three players of four
 * at −5 is the party's floor, not a feat. So once more than half the table has
 * taken it, there is nothing to tell and the answer is null.
 *
 * Pure: no vendor types, no React, unit-tested.
 */

import type { PlayerId, StageScore } from "@/lib/domain";

/** One player who took the mark, and the manches they took it on. */
export interface ExtremeTaker {
  playerId: PlayerId;
  name: string;
  /** In play order. */
  stages: number[];
}

export interface SharedExtreme {
  points: number;
  /** In seat order. */
  who: ExtremeTaker[];
}

/**
 * The extreme of `scores` — whichever `beats` the rest, starting from a bar of
 * 0 — and who took it, or null when nothing beat the bar or most of `players`
 * took it.
 */
export function sharedExtreme(
  players: readonly { playerId: PlayerId; name: string }[],
  scores: readonly StageScore[],
  beats: (points: number, than: number) => boolean,
): SharedExtreme | null {
  const points = scores.reduce(
    (best, s) => (beats(s.points, best) ? s.points : best),
    0,
  );

  if (points === 0) {
    return null;
  }

  const stagesOf = new Map<PlayerId, number[]>();

  for (const s of scores.filter(s => s.points === points)) {
    stagesOf.set(s.playerId, [...(stagesOf.get(s.playerId) ?? []), s.stage]);
  }

  if (stagesOf.size > players.length / 2) {
    return null;
  }

  const seat = (id: PlayerId) => {
    const i = players.findIndex(p => p.playerId === id);

    return i === -1 ? players.length : i;
  };

  return {
    points,
    who: [...stagesOf]
      .sort(([a], [b]) => seat(a) - seat(b))
      .map(([id, stages]) => ({
        playerId: id,
        name: players.find(p => p.playerId === id)?.name ?? "?",
        stages: stages.toSorted((a, b) => a - b),
      })),
  };
}

/**
 * The one manche every taker took the mark on, or null when it was taken on
 * more than one — then each name carries its own.
 */
export function commonStage(who: readonly ExtremeTaker[]): number | null {
  const stages = new Set(who.flatMap(t => t.stages));

  return stages.size === 1 ? [...stages][0] : null;
}

/** « 3 », « 3 et 5 », « 2, 3 et 5 ». */
function listed(items: readonly string[]): string {
  return items.length < 2
    ? items.join("")
    : `${items.slice(0, -1).join(", ")} et ${items.at(-1)}`;
}

/** « donne 3 », « donnes 2 et 4 ». */
function ownStages(unit: string, stages: readonly number[]): string {
  const noun = stages.length > 1 ? `${unit}s` : unit;

  return `${noun} ${listed(stages.map(String))}`;
}

/** What goes before the `i`-th of `count` names: nothing, a comma, or « et ». */
function joint(i: number, count: number): string {
  if (i === 0) {
    return "";
  }

  return i === count - 1 ? " et " : ", ";
}

/** One taker's name in the sentence, with what goes before and after it. */
export interface ExtremeName {
  playerId: PlayerId;
  /** Nothing, a comma, or « et ». */
  lead: string;
  name: string;
  /** Their own manches, « (donne 3) », when the takers don't share one. */
  note: string;
}

/**
 * The words around a party's extreme: « Lulu et Édouard ont perdu … à la
 * donne 4 » when the takers share a manche, « Marine (donne 3) et Lulu
 * (donne 4) ont perdu … » otherwise. `unit` is what a manche is called, lower
 * case; `verb` the verb for one taker, then for several.
 */
export function extremeWording(
  { who }: SharedExtreme,
  unit: string,
  verb: readonly [string, string],
): { names: ExtremeName[]; said: string; where: string } {
  const stage = commonStage(who);

  return {
    names: who.map((taker, i) => ({
      playerId: taker.playerId,
      lead: joint(i, who.length),
      name: taker.name,
      note: stage === null ? ` (${ownStages(unit, taker.stages)})` : "",
    })),
    said: verb[who.length > 1 ? 1 : 0],
    where: stage === null ? "" : ` à la ${unit} ${stage}`,
  };
}
