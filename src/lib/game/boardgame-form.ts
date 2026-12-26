/**
 * The boardgame editor's state, and what it turns into once saved.
 *
 * The form holds everything as typed — strings for numbers, so a half-typed
 * count is not rewritten under the cursor — and only builds the boardgame on
 * submit. Reading a saved game back into fields, building the input from them
 * and saying what keeps them from being saved all live here, away from the
 * React components that draw each section.
 *
 * Pure: no vendor types, unit-tested.
 */

import type {
  BoardGeneratorId,
  Boardgame,
  BoardgameKind,
  CategoryDef,
  NewBoardgame,
  ScoreSheetItem,
  ScoringSpec,
  TieBreakRule,
  TurnMode,
  WinCondition,
} from "@/lib/domain";

import { newEditorKey } from "./editor-key";
import { roundLimitsFromInputs, roundLimitTables } from "./round-limit";
import { sheetCategories } from "./scoring";
import { preserveUneditedScoring } from "./scoring-preserve";
import { seatOrderMatters } from "./seat-stats";
import {
  newTeamFormat,
  type TeamFormatInput,
  teamFormatsError,
} from "./team-format-input";
import { withTeamNote } from "./team-mode";
import { cleanTieBreakRules, tieBreakLineError } from "./tie-break-rules";

/** Every field of the boardgame form, as typed. */
export interface BoardgameFormState {
  name: string;
  minPlayers: string;
  maxPlayers: string;
  recMinPlayers: string;
  recMaxPlayers: string;
  avgDurationMin: string;
  // Fixed number of rounds after which the game ends (empty = open-ended).
  roundLimit: string;
  // Tours for a given number of players, where they differ (empty = roundLimit).
  roundLimitByPlayers: Record<number, string>;
  // Played in teams too; the formats the box allows, as typed.
  teamPlay: boolean;
  teamFormats: TeamFormatInput[];
  tags: string;
  // Sequential turns, or everyone-plays-at-once (Splito).
  turnMode: TurnMode;
  // Whether the app runs a clock on the turns (off for Papayoo, Odin).
  timed: boolean;
  // Whether a finished party offers to deal the next one (on for Papayoo).
  chainable: boolean;
  kind: BoardgameKind;
  // Break the stats down by turn order (first / middle / last to play).
  trackSeatStats: boolean;
  // The game can stop mid-lap, so players don't all get the same turn count.
  turnCountVaries: boolean;
  // The generator that draws this game's board ("" = played on no such board).
  boardGenerator: BoardGeneratorId | "";
  // Dice tracking (e.g. Catan's 2×d6): when on, `diceCount` × d`diceSides`.
  diceTracked: boolean;
  diceCount: string;
  diceSides: string;
  scored: boolean;
  scoreTiming: "final" | "live";
  // "total" = one number per player; "categories" = a per-category scoresheet
  // (edited via ScoreSheetEditor); "pairs" = piles shared between neighbours,
  // multiplied (Splito) — nothing to author, the rule is the same everywhere.
  entry: "total" | "categories" | "pairs";
  winKind: WinCondition["type"];
  /** The game stops as soon as a score reaches a target (Catan, Odin). */
  stopsAtTarget: boolean;
  /** The config field holding that target, when there is one. */
  stopField: string;
  /** The lap is played out before the game stops (Splendor). */
  stopAtRoundEnd: boolean;
  allowNegative: boolean;
  /** The category sheet as edited, unnamed lines included. */
  sheet: ScoreSheetItem[];
  /** The tie-break rules as edited, in the order they are tried. */
  tieBreak: TieBreakRule[];
}

const EMPTY: BoardgameFormState = {
  name: "",
  minPlayers: "",
  maxPlayers: "",
  recMinPlayers: "",
  recMaxPlayers: "",
  avgDurationMin: "",
  roundLimit: "",
  roundLimitByPlayers: {},
  teamPlay: false,
  teamFormats: [],
  tags: "",
  turnMode: "sequential",
  timed: true,
  chainable: false,
  kind: "competitive",
  trackSeatStats: false,
  turnCountVaries: false,
  boardGenerator: "",
  diceTracked: false,
  diceCount: "",
  diceSides: "",
  scored: false,
  scoreTiming: "final",
  entry: "total",
  winKind: "highest",
  stopsAtTarget: false,
  stopField: "",
  stopAtRoundEnd: false,
  allowNegative: false,
  sheet: [],
  tieBreak: [],
};

/** The form's first state: the boardgame being edited, or a blank one. */
export function formStateOf(initial: Boardgame | null): BoardgameFormState {
  if (initial === null) {
    return EMPTY;
  }

  return fromBoardgame(initial);
}

function fromBoardgame(b: Boardgame): BoardgameFormState {
  const s = b.scoring;

  return {
    name: b.name,
    minPlayers: b.minPlayers?.toString() ?? "",
    maxPlayers: b.maxPlayers?.toString() ?? "",
    recMinPlayers: b.recMinPlayers?.toString() ?? "",
    recMaxPlayers: b.recMaxPlayers?.toString() ?? "",
    avgDurationMin: b.avgDurationMin?.toString() ?? "",
    roundLimit: b.roundLimit?.toString() ?? "",
    roundLimitByPlayers: Object.fromEntries(
      Object.entries(b.roundLimitByPlayers).map(([n, limit]) => [
        Number(n),
        String(limit),
      ]),
    ),
    teamPlay: b.teamFormats !== null,
    teamFormats: (b.teamFormats ?? []).map(f => ({
      id: newEditorKey(),
      players: String(f.players),
      teams: String(f.teams),
      alternateSeats: f.alternateSeats,
    })),
    tags: b.tags.join(", "),
    turnMode: b.turnMode,
    timed: b.timed,
    chainable: b.chainable,
    kind: b.kind,
    trackSeatStats: b.trackSeatStats,
    turnCountVaries: b.turnCountVaries,
    boardGenerator: b.boardGenerator ?? "",
    diceTracked: b.dice !== null,
    diceCount: b.dice?.count?.toString() ?? "",
    diceSides: b.dice?.sides?.toString() ?? "",
    scored: s !== null,
    scoreTiming: s?.timing ?? "final",
    entry: s?.entry ?? "total",
    winKind: s?.winCondition.type ?? "highest",
    stopsAtTarget: Boolean(s?.stopCondition),
    stopField: s?.stopCondition?.field ?? "",
    stopAtRoundEnd: s?.stopCondition?.timing === "roundEnd",
    allowNegative: s?.allowNegative ?? false,
    sheet: s?.sheet ?? [],
    tieBreak: s?.tieBreak ?? [],
  };
}

/** The saved logo shown untouched, until the user starts replacing it. */
export function keptLogoOf(
  initial: Boardgame | null,
  logoEditing: boolean,
): string | null {
  if (logoEditing) {
    return null;
  }

  return initial?.logoUrl ?? null;
}

/**
 * Ticking « played in teams » too: a first blank format row to fill in, unless
 * the game already has some — unticking keeps them, for a change of mind.
 */
export function withTeamPlay(
  formats: TeamFormatInput[],
  teamPlay: boolean,
): Pick<BoardgameFormState, "teamPlay" | "teamFormats"> {
  return {
    teamPlay,
    teamFormats: teamPlay && formats.length === 0 ? [newTeamFormat()] : formats,
  };
}

/** The item with its team note trimmed: a blank note leaves no key. */
function withTrimmedNote<T extends { teamNote?: string }>(item: T): T {
  return withTeamNote(item, item.teamNote?.trim() ?? "");
}

/**
 * Trims labels and drops the leftovers of editing: fields with no label, and
 * sections with no label or no usable fields. Keeps every field's key, colours
 * and a section's ranking bonus intact.
 */
function cleanSheet(sheet: ScoreSheetItem[]): ScoreSheetItem[] {
  const clean: ScoreSheetItem[] = [];

  for (const item of sheet) {
    if ("categories" in item) {
      const categories = item.categories
        .map(c => withTrimmedNote({ ...c, label: c.label.trim() }))
        .filter(c => c.label !== "");

      if (item.label.trim() !== "" && categories.length > 0) {
        clean.push(
          withTrimmedNote({ ...item, label: item.label.trim(), categories }),
        );
      }
    } else if (item.label.trim() !== "") {
      clean.push(withTrimmedNote({ ...item, label: item.label.trim() }));
    }
  }

  return clean;
}

/**
 * Builds the scoring spec from the form's fields and the edited category sheet,
 * keeping whatever the form has no field for (`previous`) — see
 * {@link preserveUneditedScoring}.
 */
function formToScoring(
  form: BoardgameFormState,
  previous: ScoringSpec | null,
): ScoringSpec | null {
  if (!form.scored) {
    return null;
  }

  return preserveUneditedScoring(built(form), previous);
}

/** The spec exactly as the form's own fields describe it. */
function built(form: BoardgameFormState): ScoringSpec {
  const categories = form.entry === "categories";
  const lines = categories ? cleanSheet(form.sheet) : [];
  // A rule ranking on a line of the sheet only keeps a line the sheet still has.
  const tieBreak = cleanTieBreakRules(
    form.tieBreak,
    sheetCategories(lines).map(line => line.key),
  );

  return {
    timing: form.scoreTiming,
    entry: form.entry,
    stopCondition: form.stopsAtTarget
      ? {
          type: "scoreTarget",
          field: form.stopField.trim() || "pointsToWin",
          timing: form.stopAtRoundEnd ? "roundEnd" : "immediate",
        }
      : null,
    winCondition: { type: form.winKind },
    allowNegative: form.allowNegative,
    ...(categories ? { sheet: lines } : {}),
    // Left out rather than emptied: an absent key is how the rest of the app
    // reads « this rulebook separates nobody », and it is what a game whose
    // last rule was just deleted has to go back to.
    ...(tieBreak.length > 0 ? { tieBreak } : {}),
  };
}

/** A typed number, or null when the box is empty or holds no number. */
function toNum(s: string): number | null {
  const t = s.trim();

  if (t === "") {
    return null;
  }

  const n = Number(t);

  return Number.isFinite(n) ? n : null;
}

/** The tables a tour count can be typed for — see `roundLimitTables`. */
export function tablesOf(
  form: Pick<
    BoardgameFormState,
    "minPlayers" | "maxPlayers" | "roundLimitByPlayers"
  >,
): number[] {
  return roundLimitTables(
    toNum(form.minPlayers),
    toNum(form.maxPlayers),
    Object.keys(form.roundLimitByPlayers).map(Number),
  );
}

/**
 * The boardgame to save, from the form's fields and the logo resolved for it.
 * `previous` is the scoring spec of the game being edited (null on creation),
 * whose fields the form has no box for are carried over.
 */
export function boardgameInputOf(
  form: BoardgameFormState,
  logoUrl: string | null,
  previous: ScoringSpec | null,
): NewBoardgame {
  return {
    name: form.name.trim(),
    logoUrl,
    minPlayers: toNum(form.minPlayers),
    maxPlayers: toNum(form.maxPlayers),
    roundLimit: toNum(form.roundLimit),
    roundLimitByPlayers: roundLimitsFromInputs(form.roundLimitByPlayers),
    recMinPlayers: toNum(form.recMinPlayers),
    recMaxPlayers: toNum(form.recMaxPlayers),
    avgDurationMin: toNum(form.avgDurationMin),
    teamFormats:
      form.teamPlay && form.teamFormats.length > 0
        ? form.teamFormats.map(f => ({
            players: Number(f.players),
            teams: Number(f.teams),
            alternateSeats: f.alternateSeats,
          }))
        : null,
    tags: form.tags
      .split(",")
      .map(t => t.trim())
      .filter(Boolean),
    turnMode: form.turnMode,
    timed: form.timed,
    chainable: form.chainable,
    kind: form.kind,
    // Switching a game to "everybody at once" must also clear a seat-order
    // tracking left on from before, or the stats would keep a table nothing
    // can fill.
    trackSeatStats: seatOrderMatters(form.turnMode) && form.trackSeatStats,
    turnCountVaries: form.turnCountVaries,
    boardGenerator: form.boardGenerator === "" ? null : form.boardGenerator,
    dice: form.diceTracked
      ? {
          count: toNum(form.diceCount) ?? 2,
          sides: toNum(form.diceSides) ?? 6,
        }
      : null,
    scoring: formToScoring(form, previous),
  };
}

/**
 * The sheet's lines as they will be saved (an unnamed one is not) — what a
 * tie-break rule may rank on — or undefined for a game not scored by categories.
 */
export function savedLines(
  form: BoardgameFormState,
): CategoryDef[] | undefined {
  if (form.entry !== "categories") {
    return undefined;
  }

  return sheetCategories(cleanSheet(form.sheet));
}

/**
 * What stops the form from being saved, or null: the team formats, then a
 * tie-break rule ranking on a line the sheet does not have — only on a scored
 * game, the only kind that keeps its rules.
 */
export function submitError(form: BoardgameFormState): string | null {
  const teamError = teamPlayError(form);

  if (teamError !== null || !form.scored) {
    return teamError;
  }

  return tieBreakLineError(
    form.tieBreak,
    (savedLines(form) ?? []).map(line => line.key),
  );
}

/** What stops the team formats from being saved, when the game is played in teams. */
function teamPlayError(form: BoardgameFormState): string | null {
  if (!form.teamPlay) {
    return null;
  }

  return teamFormatsError(form.teamFormats);
}
