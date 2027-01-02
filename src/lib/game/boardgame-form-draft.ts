/**
 * What the boardgame form keeps as a draft: every field as typed, and the part
 * of the logo picker a reload can give back.
 *
 * A team format is kept without its editor id, which is drawn anew each time the
 * form opens: kept, it would make every reload look like a change of the record.
 * The nested objects keep the keys no schema below names, so a property the
 * scoring gains later is not lost on the way through a draft.
 *
 * Pure: no vendor types, unit-tested.
 */

import {
  BOARD_GENERATORS,
  type CategoryDef,
  type ScoreSheetItem,
  type TieBreakRule,
} from "@/lib/domain";
import type { DraftFields } from "@/lib/ui/form-draft";
import { z } from "@/lib/zod";

import type { BoardgameFormState } from "./boardgame-form";
import { newTeamFormat, type TeamFormatInput } from "./team-format-input";

/** Where a new logo comes from: a picked file, a link, or the clipboard. */
export type LogoSource = "file" | "url" | "paste";

/** What the logo picker can take back after a reload. */
export interface LogoDraft {
  /** The logo previewed, and saved unless a link is still being typed. */
  url: string | null;
  source: LogoSource;
  /** The link as typed, in URL mode. */
  urlInput: string;
  /** Whether the picker is shown, rather than the saved logo untouched. */
  editing: boolean;
  /** What the UI shows as the chosen file (its name, or « Image collée »). */
  fileName: string | null;
  /** The chosen image never reached Storage: it has to be chosen again. */
  unsent: boolean;
}

export type BoardgameDraft = Omit<BoardgameFormState, "teamFormats"> & {
  teamFormats: Array<Omit<TeamFormatInput, "id">>;
  logo: LogoDraft;
};

const categorySchema: z.ZodType<CategoryDef> = z.looseObject({
  key: z.string(),
  label: z.string(),
  colors: z.array(z.string()).optional(),
  icon: z.string().optional(),
  derived: z.literal("stageGoals").optional(),
  teamNote: z.string().optional(),
  // A section is told from a line by having lines: a broken section must not
  // be read as a line.
  categories: z.never().optional(),
});

const sheetItemSchema: z.ZodType<ScoreSheetItem> = z.union([
  categorySchema,
  z.looseObject({
    label: z.string(),
    categories: z.array(categorySchema),
    rankBonus: z.array(z.number()).optional(),
    showDetail: z.boolean().optional(),
    teamNote: z.string().optional(),
  }),
]);

const tieBreakSchema: z.ZodType<TieBreakRule> = z.looseObject({
  key: z.string(),
  label: z.string(),
  direction: z.enum(["highest", "lowest"]).optional(),
  source: z.enum(["currentTurn", "ask", "lastStage", "category"]),
  help: z.string().optional(),
  category: z.string().optional(),
});

const logoSchema: z.ZodType<LogoDraft> = z.object({
  url: z.string().nullable(),
  source: z.enum(["file", "url", "paste"]),
  urlInput: z.string(),
  editing: z.boolean(),
  fileName: z.string().nullable(),
  unsent: z.boolean(),
});

const text = z.string();
const flag = z.boolean();

export const BOARDGAME_DRAFT_FIELDS: DraftFields<BoardgameDraft> = {
  name: { label: "Nom du jeu", schema: text },
  minPlayers: { label: "Joueurs min", schema: text },
  maxPlayers: { label: "Joueurs max", schema: text },
  recMinPlayers: { label: "Conseillé min", schema: text },
  recMaxPlayers: { label: "Conseillé max", schema: text },
  avgDurationMin: { label: "Durée moyenne", schema: text },
  tags: { label: "Tags", schema: text },
  turnMode: {
    label: "Mode de jeu",
    schema: z.enum(["sequential", "simultaneous"]),
  },
  roundLimit: { label: "Nombre de tours", schema: text },
  roundLimitByPlayers: {
    label: "Tours selon le nombre de joueurs",
    schema: z.record(z.string(), text),
  },
  teamPlay: { label: "Jeu par équipes", schema: flag },
  teamFormats: {
    label: "Formats d'équipes",
    schema: z.array(
      // The defaults are for a draft kept before the format had these.
      z.object({
        players: text,
        maxPlayers: text.default(""),
        teams: text,
        alternateSeats: flag,
        uneven: flag.default(false),
        teamsOnly: flag.default(false),
      }),
    ),
  },
  timed: { label: "Chronométrer les tours", schema: flag },
  turnCountVaries: { label: "Arrêt en plein tour de table", schema: flag },
  trackSeatStats: { label: "Statistiques selon l'ordre de jeu", schema: flag },
  chainable: { label: "Enchaîner les parties", schema: flag },
  kind: {
    label: "Type de jeu",
    schema: z.enum(["competitive", "cooperative", "hybrid"]),
  },
  boardGenerator: {
    label: "Générateur de plateau",
    schema: z.enum(["", ...BOARD_GENERATORS.map(generator => generator.id)]),
  },
  diceTracked: { label: "Suivi des dés", schema: flag },
  diceCount: { label: "Nombre de dés", schema: text },
  diceSides: { label: "Faces par dé", schema: text },
  scored: { label: "Jeu à points", schema: flag },
  scoreTiming: { label: "Comptage", schema: z.enum(["final", "live"]) },
  winKind: {
    label: "Condition de victoire",
    schema: z.enum(["highest", "lowest"]),
  },
  entry: {
    label: "Décompte des points",
    schema: z.enum(["total", "categories", "pairs"]),
  },
  stopsAtTarget: { label: "Objectif de points", schema: flag },
  stopAtRoundEnd: { label: "Fin du tour de table", schema: flag },
  stopField: { label: "Champ de l'objectif", schema: text },
  allowNegative: { label: "Scores négatifs", schema: flag },
  sheet: { label: "Feuille de score", schema: z.array(sheetItemSchema) },
  tieBreak: { label: "Départage", schema: z.array(tieBreakSchema) },
  logo: { label: "Logo", schema: logoSchema },
};

/** The value to keep for the form and the logo picker as they stand. */
export function boardgameDraftOf(
  form: BoardgameFormState,
  logo: LogoDraft,
): BoardgameDraft {
  return {
    ...form,
    teamFormats: form.teamFormats.map(({ id: _id, ...format }) => format),
    logo,
  };
}

/** The form's fields out of a kept value, each format with a fresh id. */
export function formOfDraft({
  logo: _logo,
  teamFormats,
  ...form
}: BoardgameDraft): BoardgameFormState {
  return {
    ...form,
    teamFormats: teamFormats.map(format => ({ ...newTeamFormat(), ...format })),
  };
}
