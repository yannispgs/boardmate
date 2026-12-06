/**
 * Where one party sits among the parties before it: the geometry the recap's
 * bars are drawn from, and the percentile the figure falls in.
 *
 * Pure: no vendor types, unit-tested.
 */

import type { ScoreDirection } from "./scoring";

export interface Spread {
  /** The figure the bar starts on, at its left end. */
  left: number;
  /** The figure it ends on — the good end, whenever the measure has one. */
  right: number;
  /** Each past party at its place along the bar, 0 = left, 1 = right. */
  marks: number[];
  /** This party, on the same scale: where the cursor goes. */
  cursor: number;
  /**
   * Where the band past the measure's reference figure starts and how it
   * reddens, or null when the measure has no reference at all.
   */
  anchor: SpreadAnchor | null;
}

/** A measure's reference figure, and the band past it, placed on the bar. */
export interface SpreadAnchor {
  /**
   * The reference's place along the scale, 0 = left, 1 = right — where the band
   * begins.
   *
   * **Clamped, never scaled to.** It is the one figure that can fall outside the
   * player's own range, and letting it stretch the scale would ruin the bar's
   * actual job: on a real history of two parties at 52 and 56, widening to hold
   * 100 crushes both into the leftmost twelfth of the track, and comparing his
   * parties to each other is what the bar is for. Pinned to the end instead, it
   * still says the true thing — everything he played is on one side of it.
   */
  at: number;
  /**
   * The two places the tint ramps between — the reference, and the ceiling past
   * which it stays at full strength — **unclamped on purpose**. Either can fall
   * off the bar, and both have to keep their true place.
   *
   * That is the whole reason this is a pair of positions and not a strength per
   * end. A tint stretched over whatever width the band happens to have would
   * reach full strength at 130 on one player's history and at 400 on another's,
   * which is a colour that says « the right of your own range » — something the
   * geometry already says, and not what a ceiling is for.
   *
   * Null when every party landed on the same figure: no width, so no distance
   * for a ramp to run over.
   */
  ramp: { from: number; to: number } | null;
}

/**
 * The bar behind one measure, or `null` when there is nothing to draw — a first
 * party has a figure and no spread.
 *
 * **The good end is always the right one.** Stacked one under the other, bars
 * that disagreed on which way is up would make a column of cursors where a
 * cursor far right means a fine evening on one line and a poor one on the next
 * — read at a glance, which is the only way a column of bars is read. So a
 * measure whose small figure wins (a placement, the laps of a Catan race,
 * Odin's points) runs its scale backwards, and its two end labels swap with it.
 *
 * A measure with no good end at all (a share of the table's time) keeps the
 * natural order, smallest first: there is nothing to point the other way.
 *
 * Parties that all landed on the same figure have no width. Rather than divide
 * by nothing, everything stacks in the middle: one mark with the cursor on it,
 * which is exactly what happened.
 */
export function spread(
  past: readonly number[],
  value: number,
  direction: ScoreDirection | null,
  anchor?: Readonly<{ value: number; ceiling: number }>,
): Spread | null {
  if (past.length === 0) {
    return null;
  }

  const all = [...past, value];
  const min = Math.min(...all);
  const max = Math.max(...all);
  const width = max - min;
  const descending = direction === "lowest";

  const at = (v: number) => {
    if (width === 0) {
      return 0.5;
    }

    const t = (v - min) / width;

    return descending ? 1 - t : t;
  };

  // Only the anchor needs this: every other figure is one of the values the
  // scale was built from, so it lands inside by construction.
  const clamped = (v: number) => {
    if (width === 0) {
      if (v === min) {
        return 0.5;
      }

      // On a descending scale the small figure is the right-hand end, so which
      // side « below everything » lands on depends on which way the bar runs.
      return v < min === descending ? 1 : 0;
    }

    return Math.min(1, Math.max(0, at(v)));
  };

  // The ramp is placed by `at`, which is unclamped: the ceiling in particular
  // sits off the bar on most histories, and moving it to the end would be the
  // one thing that makes the tint mean a different figure on every player's
  // line.
  const placed = (a: Readonly<{ value: number; ceiling: number }>) => {
    return {
      at: clamped(a.value),
      ramp: width === 0 ? null : { from: at(a.value), to: at(a.ceiling) },
    };
  };

  return {
    left: descending ? max : min,
    right: descending ? min : max,
    marks: past.map(at),
    cursor: at(value),
    anchor: anchor === undefined ? null : placed(anchor),
  };
}

/**
 * The « top X % » of his own parties this one falls in: rank 3 out of 4 is the
 * top 75 %, rank 1 out of 4 the top 25 %. Smaller is better.
 *
 * Read off the **rank**, never off the figures: a measure whose small end is
 * the good one (Odin's points, the laps of a Catan race) then needs no special
 * case, because the rank already knows which way is up.
 */
export function topPercent(rank: number, total: number): number {
  return Math.round((rank / total) * 100);
}

/**
 * Above this many parties of his own, a rank stops meaning anything: « 37ᵉ sur
 * 62 » is a number the reader has to divide himself. At or below it the rank is
 * the better sentence — it is exact, and a percentage over ten parties can only
 * land on ten values anyway.
 */
const RANK_UP_TO = 10;

/** Where one party sits among a player's own — the two ends get their own word. */
export type Standing =
  | { kind: "best" }
  | { kind: "worst" }
  | { kind: "same"; others: number }
  | { kind: "rank"; rank: number; total: number }
  | { kind: "percent"; percent: number };

/**
 * How this party should be said, given where it ranks among the player's own.
 *
 * The two ends come first and are read off the **figures**, not off the rank:
 * ranks are shared by ties, so the worst of three parties two of which tie for
 * last carries rank 2, not rank 3. Comparing the figure to the end of the scale
 * catches those ex-æquo, which is the point — a party nothing beat is his best
 * whether or not it was beaten to it.
 *
 * A run where every figure is identical is neither: it is the same party played
 * over, and calling it his best would be flattery. Nor is it a rank — nothing
 * beat it, so it would come out « 1ʳᵉ », which on a player who finished last
 * every time reads as the very opposite of the « 100 » printed next to it. It
 * is said as what it is: the same as the others.
 */
export function standing(
  rank: number,
  value: number,
  past: readonly number[],
  direction: ScoreDirection,
): Standing {
  const low = Math.min(value, ...past);
  const high = Math.max(value, ...past);
  const best = direction === "highest" ? high : low;
  const worst = direction === "highest" ? low : high;

  if (low === high) {
    return { kind: "same", others: past.length };
  }

  if (value === best) {
    return { kind: "best" };
  }

  if (value === worst) {
    return { kind: "worst" };
  }

  const total = past.length + 1;

  if (total <= RANK_UP_TO) {
    return { kind: "rank", rank, total };
  }

  return { kind: "percent", percent: topPercent(rank, total) };
}

/** The share of his own parties that counts as one end of his range. */
const EDGE_PERCENT = 20;

/** How loudly a standing should be said: worth noticing, or just a figure. */
export type Tone = "good" | "bad" | "neutral";

/**
 * Whether a standing is worth colouring — the top fifth of his own parties, the
 * bottom fifth, or neither.
 *
 * The two ends are always coloured, whatever the arithmetic says: on three
 * parties his best is the top 33 %, and leaving « sa meilleure » grey because
 * three is a small number would be the one reading nobody would accept. Past
 * five parties the ends fall inside the fifth anyway, so the rule and the
 * exception agree and only the short histories need saying.
 */
export function standingTone(where: Standing): Tone {
  if (where.kind === "best") {
    return "good";
  }

  if (where.kind === "worst") {
    return "bad";
  }

  if (where.kind === "same") {
    return "neutral";
  }

  const percent =
    where.kind === "percent"
      ? where.percent
      : topPercent(where.rank, where.total);

  if (percent <= EDGE_PERCENT) {
    return "good";
  }

  return percent > 100 - EDGE_PERCENT ? "bad" : "neutral";
}
