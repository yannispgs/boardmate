/**
 * Where one of tonight's figures stands among the same figure on the parties
 * before it, said three ways: the bar, the gap to their average and the rank.
 *
 * Pure: no vendor types, unit-tested.
 */

import { formatDuration } from "./format-time";
import type { Gauge } from "./party-gauge";
import { gauge } from "./party-gauge";
import type { StatDelta } from "./stat-delta";
import { statDelta } from "./stat-delta";

/** How a figure is written, which also sets what counts as the same figure. */
export interface FigureStyle {
  /** Decimals the figure is read to. */
  digits: number;
  format: (value: number) => string;
}

/** Durations, read to the second. */
export const DURATION_STYLE: FigureStyle = {
  digits: 0,
  format: formatDuration,
};

/** Scores and counts: one decimal at most, none on a whole number. */
export const NUMBER_STYLE: FigureStyle = {
  digits: 1,
  format: value => String(Number(value.toFixed(1))),
};

/** A place among the parties, counted from the nearer end of the scale. */
export interface StatRank {
  /** Which end it is counted from; « level » when every party matched it. */
  end: "top" | "bottom" | "level";
  place: number;
  /** How many parties are ranked, tonight included. */
  total: number;
}

/** What a figure's tile says about the parties before it. */
export interface FigureStanding {
  gauge: Gauge | null;
  delta: StatDelta | null;
  rank: StatRank | null;
}

/**
 * Tonight's rank among the past parties, or `null` without any. Ties share the
 * better rank, and a figure in the very middle is counted from the top.
 */
export function rankAmong(
  past: readonly number[],
  value: number,
): StatRank | null {
  if (past.length === 0) {
    return null;
  }

  const above = past.filter(p => p > value).length;
  const below = past.filter(p => p < value).length;
  const total = past.length + 1;

  if (above === 0 && below === 0) {
    return { end: "level", place: 1, total };
  }

  return above <= below
    ? { end: "top", place: above + 1, total }
    : { end: "bottom", place: below + 1, total };
}

export function figureStanding(
  past: readonly number[],
  value: number,
  { digits, format }: FigureStyle,
): FigureStanding {
  // Two parties that read the same on screen are tied, whatever the decimals
  // nobody sees — and the bar, the gap and the rank are measured on the same
  // figures, or one would contradict the other.
  const shown = (v: number) => {
    return Number(v.toFixed(digits));
  };
  const tonight = shown(value);
  const before = past.map(shown);
  const average =
    before.length === 0
      ? null
      : before.reduce((sum, p) => sum + p, 0) / before.length;

  return {
    gauge: gauge(before, tonight),
    delta: statDelta(tonight, average, digits, format),
    rank: rankAmong(before, tonight),
  };
}
