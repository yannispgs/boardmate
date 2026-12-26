/**
 * Aggregates category-scored games into point-distribution slices for the stats
 * charts: how a player's / a game's points split across the top level of the
 * scoresheet — its subsections and its plain lines alike, each counting for one
 * (Cascadia's Animaux / Biomes / Pommes de pin, Wingspan's every line) — and,
 * inside a subsection the game flagged `showDetail`, across its own lines. A
 * game counts as soon as its stored breakdown says anything about the sheet.
 * Pure: no vendor types, unit-tested.
 */
import type {
  BoardgameId,
  CategoryDef,
  CategorySubsection,
  GameStatsRecord,
  PlayerId,
  ScoreSheetItem,
} from "@/lib/domain";
import { isSubsection, sheetCategories } from "@/lib/game/scoring";

/** One wedge of a distribution: a label, its mean points, and a colour. */
export interface Slice {
  label: string;
  value: number;
  color: string;
}

// Distinct hues handed out to whatever the top level of the sheet turns out to
// be — its subsections, or its lines when it has none. Eight of them: past that
// a donut is unreadable anyway, so repeating a hue costs nothing.
const PALETTE = [
  "#6366f1",
  "#10b981",
  "#f59e0b",
  "#ec4899",
  "#06b6d4",
  "#8b5cf6",
  "#84cc16",
  "#f43f5e",
];
/** The palette hue at `i`, wrapping round for a sheet longer than the palette. */
function paletteColor(i: number): string {
  return PALETTE[i % PALETTE.length];
}

/** A subsection (its category keys) or a standalone line (its own single key). */
export interface CategoryGroup {
  label: string;
  keys: string[];
  color: string;
}

/**
 * The sheet's top level, one group per entry and in sheet order: a subsection
 * counts as one (Cascadia's Animaux, Biomes), a standalone line counts as
 * itself (its pine cones).
 *
 * A standalone line keeps its own name rather than being swept with the others
 * into a "Divers" bundle — that bundle held exactly one line on the only sheet
 * that has any, and replaced a name we already had with a word that says
 * nothing. Should a sheet one day carry enough loose lines to crowd the donut,
 * the answer is to name a subsection for them in the sheet, not to hide them
 * behind a vague label here.
 */
export function categoryGroups(sheet: ScoreSheetItem[]): CategoryGroup[] {
  return sheet.map((item, i) => ({
    label: item.label,
    keys: isSubsection(item) ? item.categories.map(c => c.key) : [item.key],
    color: paletteColor(i),
  }));
}

/**
 * The subsections the game says are worth breaking down further (Cascadia:
 * "Animaux"), in sheet order — each one earns its own view in the charts.
 */
export function detailSubsections(
  sheet: ScoreSheetItem[],
): CategorySubsection[] {
  return sheet.filter(isSubsection).filter(s => s.showDetail === true);
}

/**
 * True when a breakdown says something about this sheet — it carries at least
 * one of its categories.
 *
 * It deliberately does NOT demand a value for every category. Requiring that
 * made adding a line to a sheet silently destructive: no past game can hold a
 * key invented today, so every one of them stopped counting and the charts went
 * blank. A line a game has no value for is left out of that line's mean instead
 * (see `meanPoints`): the line was not on that party's sheet.
 */
export function hasUsableBreakdown(
  sheet: ScoreSheetItem[],
  breakdown: Record<string, number> | null,
): boolean {
  if (!breakdown) {
    return false;
  }

  return sheetCategories(sheet).some(c => c.key in breakdown);
}

/**
 * Every usable per-category breakdown across the games — of one player when
 * `playerId` is given, otherwise of all participants.
 */
export function usableBreakdowns(
  records: GameStatsRecord[],
  sheet: ScoreSheetItem[],
  playerId?: PlayerId,
): Record<string, number>[] {
  const out: Record<string, number>[] = [];

  for (const record of records) {
    for (const p of record.players) {
      if (playerId && p.playerId !== playerId) {
        continue;
      }

      const breakdown = p.scoreBreakdown ?? null;

      if (hasUsableBreakdown(sheet, breakdown)) {
        out.push(breakdown as Record<string, number>);
      }
    }
  }

  return out;
}

/**
 * How many finished games of one boardgame already carry points under each
 * category key — what the score sheet editor warns with before a line is
 * dropped. A game counts once, however many of its players scored under the key.
 *
 * Keyed by category key and not by label, because the label is what the owner
 * edits freely: only the key ties a recorded point to the line it was scored on.
 */
export function breakdownUsage(
  records: GameStatsRecord[],
  boardgameId: BoardgameId,
): Record<string, number> {
  const counts: Record<string, number> = {};

  for (const record of records) {
    if (record.boardgameId !== boardgameId) {
      continue;
    }

    const scored = new Set<string>();

    for (const p of record.players) {
      for (const key of Object.keys(p.scoreBreakdown ?? {})) {
        scored.add(key);
      }
    }

    for (const key of scored) {
      counts[key] = (counts[key] ?? 0) + 1;
    }
  }

  return counts;
}

/**
 * Mean of the `keys` summed, over the breakdowns that hold at least one of them
 * (0 when none does). Given every key of a sheet, a party's mean score.
 *
 * A breakdown always holds every line of the sheet the party was scored on, so
 * one without the keys is a party whose sheet did not have them: a line added
 * since, or one an extension adds (Océanie's nectar) or takes away
 * (Correspondances' Darwin pawn). Counting it as 0 would dilute the line with
 * parties that could never score on it.
 */
export function meanPoints(
  breakdowns: Record<string, number>[],
  keys: string[],
): number {
  const holding = breakdowns.filter(b => keys.some(k => k in b));

  if (holding.length === 0) {
    return 0;
  }

  const sum = holding.reduce(
    (total, b) => total + keys.reduce((s, k) => s + (b[k] ?? 0), 0),
    0,
  );

  return sum / holding.length;
}

/** Mean points per top-level GROUP of the sheet over the breakdowns. */
export function groupSlices(
  sheet: ScoreSheetItem[],
  breakdowns: Record<string, number>[],
): Slice[] {
  return categoryGroups(sheet).map(g => ({
    label: g.label,
    color: g.color,
    value: meanPoints(breakdowns, g.keys),
  }));
}

/** Mean points per CATEGORY of a group over the breakdowns (each its own colour). */
export function categorySlices(
  categories: CategoryDef[],
  breakdowns: Record<string, number>[],
): Slice[] {
  return categories.map((c, i) => ({
    label: c.label,
    // A game that named its own colours keeps them (Cascadia's animals); one
    // that didn't gets told apart by the palette rather than by nothing.
    color: c.colors?.[0] ?? paletteColor(i),
    value: meanPoints(breakdowns, [c.key]),
  }));
}
