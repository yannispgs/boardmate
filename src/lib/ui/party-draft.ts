/**
 * What the drafts of a party hold — a past one being recorded or corrected, a
 * new one being set up — and what is made of a draft whose players, extensions
 * or scenarios are no longer there. Ids only, never whole games or players:
 * they are looked up again in the lists of the moment.
 *
 * Pure: no React, unit-tested.
 */

import type {
  BoardgameId,
  ConfigId,
  ConfigValues,
  Extension,
  ExtensionId,
  ExtensionScenarioId,
  PlayerId,
  StageScore,
} from "@/lib/domain";
import type { BetManche } from "@/lib/game/bet-finished";
import { BLANK_CAMPS, type CampsEntry } from "@/lib/game/end-camps";
import type { StageGoalRaw } from "@/lib/game/finished-goals";
import type { LadderManche, MancheMode } from "@/lib/game/ladder-finished";
import type { StagePick } from "@/lib/game/stage";
import { type DraftFields, draftId } from "@/lib/ui/form-draft";
import { z } from "@/lib/zod";

/** The teams as drawn, and the table they were drawn for. */
export interface DrawnTeams {
  key: string;
  teamOf: Record<PlayerId, number>;
}

/** What both a past party and a new one are set up with. */
export interface PartyTable {
  /** In seat order. */
  playerIds: PlayerId[];
  extensionIds: ExtensionId[];
  scenarioByExtension: Record<ExtensionId, ExtensionScenarioId>;
  /** The goal tiles, one per manche (Wingspan). */
  picks: StagePick[];
  teams: DrawnTeams | null;
}

/** The scores as typed, on whichever way of writing them down is open. */
export interface ScoreEntry {
  entryMode: "total" | "detail";
  totals: Record<string, string>;
  catRaw: Record<string, Record<string, string>>;
  piles: Record<string, number>;
}

/** « Ajouter une partie terminée », whole. */
export interface FinishedParty extends PartyTable, ScoreEntry {
  boardgameId: BoardgameId | null;
  endedAt: string;
  stageRaw: StageGoalRaw;
  /** `null` while the form's own suggestion stands. */
  winnerIds: PlayerId[] | null;
  /** The camp that won and each player's fate, in a game won by a camp. */
  camps: CampsEntry;
  mancheMode: MancheMode;
  /** Each keyed by a number of its own: removing one shifts the others. */
  manches: Array<{ key: number; manche: LadderManche }>;
  betManches: Array<{ key: number; manche: BetManche }>;
}

/** The new-party funnel, and how far it was walked. */
export interface NewParty extends PartyTable {
  step: 1 | 2 | 3 | 4;
  boardgameId: BoardgameId | null;
  configId: ConfigId | null;
  /** The attributes typed over the defaults, for this party only. */
  edits: ConfigValues;
}

/** A finished party's scores being corrected. */
export interface ScoreCorrectionEntry extends ScoreEntry {
  stageScores: StageScore[];
  picked: PlayerId[] | null;
}

/** A finished party's date and length being corrected. */
export interface TimeCorrectionEntry {
  start: string;
  mode: "total" | "turns";
  total: string;
  /** The turns retyped, by turn id. */
  lengths: Record<string, string>;
}

/** Nothing chosen yet but the game: what going back to it forgets. */
export const BLANK_SETUP = {
  extensionIds: [],
  scenarioByExtension: {},
  picks: [],
  teams: null,
  edits: {},
} satisfies Omit<NewParty, "step" | "boardgameId" | "configId" | "playerIds">;

export const BLANK_NEW_PARTY: NewParty = {
  ...BLANK_SETUP,
  step: 1,
  boardgameId: null,
  configId: null,
  playerIds: [],
};

export function blankFinishedParty(today: string): FinishedParty {
  return {
    boardgameId: null,
    playerIds: [],
    endedAt: today,
    entryMode: "total",
    totals: {},
    catRaw: {},
    piles: {},
    extensionIds: [],
    scenarioByExtension: {},
    picks: [],
    stageRaw: {},
    teams: null,
    winnerIds: null,
    camps: BLANK_CAMPS,
    mancheMode: "total",
    manches: [],
    betManches: [],
  };
}

const playerIdList = z.array(draftId<PlayerId>());
const cells = z.record(z.string(), z.record(z.string(), z.string()));
const texts = z.record(z.string(), z.string());

/** One of the games still on offer, or none. */
function offeredGame(
  ids: readonly BoardgameId[],
): z.ZodType<BoardgameId | null> {
  return z.custom<BoardgameId | null>(
    value => value === null || (ids as readonly unknown[]).includes(value),
  );
}

const TABLE_FIELDS: DraftFields<PartyTable> = {
  playerIds: { label: "Joueurs", schema: playerIdList },
  extensionIds: {
    label: "Extensions",
    schema: z.array(draftId<ExtensionId>()),
  },
  scenarioByExtension: {
    label: "Scénario",
    schema: z.record(draftId<ExtensionId>(), draftId<ExtensionScenarioId>()),
  },
  picks: {
    label: "Objectifs de manche",
    schema: z.array(z.object({ goalKey: z.string(), goalParams: texts })),
  },
  teams: {
    label: "Équipes",
    schema: z
      .object({
        key: z.string(),
        teamOf: z.record(draftId<PlayerId>(), z.number()),
      })
      .nullable(),
  },
};

const SCORE_FIELDS: DraftFields<ScoreEntry> = {
  entryMode: {
    label: "Mode de saisie",
    schema: z.enum(["total", "detail"]),
  },
  totals: { label: "Scores", schema: texts },
  catRaw: { label: "Détail des points", schema: cells },
  piles: { label: "Tas", schema: z.record(z.string(), z.number()) },
};

const winners = { label: "Vainqueur", schema: playerIdList.nullable() };

/** The fields of a past party, `gameIds` being the games it can be of. */
export function finishedPartyFields(
  gameIds: readonly BoardgameId[],
): DraftFields<FinishedParty> {
  return {
    boardgameId: { label: "Jeu", schema: offeredGame(gameIds) },
    ...TABLE_FIELDS,
    ...SCORE_FIELDS,
    endedAt: { label: "Date de fin", schema: z.string(), suggested: true },
    stageRaw: { label: "Points d'objectif", schema: cells },
    winnerIds: winners,
    camps: {
      label: "Camp vainqueur",
      schema: z.object({ camp: z.string().nullable(), fates: texts }),
    },
    mancheMode: {
      label: "Saisie des manches",
      schema: z.enum(["total", "detail"]),
    },
    manches: {
      label: "Manches",
      schema: z.array(
        z.object({
          key: z.number(),
          manche: z.record(
            z.string(),
            z.object({
              points: z.number().nullable(),
              cleared: z.boolean(),
            }),
          ),
        }),
      ),
    },
    betManches: {
      label: "Manches",
      schema: z.array(
        z.object({
          key: z.number(),
          manche: z.record(
            z.string(),
            z.object({ points: z.number().nullable(), hedged: z.boolean() }),
          ),
        }),
      ),
    },
  };
}

/** The fields of the funnel, `gameIds` being the games it can start. */
export function newPartyFields(
  gameIds: readonly BoardgameId[],
): DraftFields<NewParty> {
  return {
    step: {
      label: "Étape",
      schema: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
    },
    boardgameId: { label: "Jeu", schema: offeredGame(gameIds) },
    configId: {
      label: "Configuration",
      schema: draftId<ConfigId>().nullable(),
    },
    ...TABLE_FIELDS,
    edits: {
      label: "Attributs de la partie",
      schema: z.record(z.string(), z.unknown()),
    },
  };
}

export const SCORE_CORRECTION_FIELDS: DraftFields<ScoreCorrectionEntry> = {
  ...SCORE_FIELDS,
  stageScores: {
    label: "Manches",
    schema: z.array(
      z.object({
        stage: z.number(),
        playerId: draftId<PlayerId>(),
        points: z.number(),
        cleared: z.boolean().optional(),
        hedged: z.boolean().optional(),
      }),
    ),
  },
  picked: winners,
};

export const TIME_CORRECTION_FIELDS: DraftFields<TimeCorrectionEntry> = {
  start: { label: "Début de la partie", schema: z.string() },
  mode: { label: "Durée", schema: z.enum(["total", "turns"]) },
  total: { label: "Temps de jeu", schema: z.string() },
  lengths: { label: "Durée des tours", schema: texts },
};

/**
 * Manches in one order whatever order they were read or re-entered in, so that
 * only a changed line reads as a change.
 */
export function orderedStageScores(
  scores: readonly StageScore[],
): StageScore[] {
  return [...scores].sort(
    (a, b) => a.stage - b.stage || a.playerId.localeCompare(b.playerId),
  );
}

/** A resumed draft made to fit what can still be chosen. */
export interface FittedDraft<V> {
  value: V;
  /** Labels of what could not be taken back. */
  lost: string[];
}

/**
 * A past party whose players can no longer all sit down: those left stay, and
 * what hangs off the seats goes, as when one of them is taken off the table.
 */
export function fitFinishedParty(
  draft: FinishedParty,
  seatable: readonly PlayerId[],
): FittedDraft<FinishedParty> {
  const playerIds = draft.playerIds.filter(id => seatable.includes(id));

  if (playerIds.length === draft.playerIds.length) {
    return { value: draft, lost: [] };
  }

  return {
    value: { ...draft, playerIds, piles: {}, winnerIds: null },
    lost: [TABLE_FIELDS.playerIds.label],
  };
}

/**
 * The funnel resumed only as far as what was taken back allows: back to the
 * game with none, back to the players with a table the game can't be dealt to.
 */
export function fitNewParty(
  draft: NewParty,
  seatable: readonly PlayerId[],
  game: { minPlayers: number | null; maxPlayers: number | null } | undefined,
): FittedDraft<NewParty> {
  const playerIds = draft.playerIds.filter(id => seatable.includes(id));
  const lost =
    playerIds.length < draft.playerIds.length
      ? [TABLE_FIELDS.playerIds.label]
      : [];

  if (game === undefined) {
    return { value: BLANK_NEW_PARTY, lost };
  }

  const dealable =
    lost.length === 0 &&
    playerIds.length >= (game.minPlayers ?? 1) &&
    playerIds.length <= (game.maxPlayers ?? playerIds.length);
  const step = draft.step === 4 && !dealable ? 3 : draft.step;

  return { value: { ...draft, playerIds, step }, lost };
}

/**
 * The extensions and scenarios chosen, without those the game no longer
 * offers — or `null` when it still offers every one of them.
 */
export function withoutRetired(
  chosen: Pick<PartyTable, "extensionIds" | "scenarioByExtension">,
  offered: readonly Extension[],
):
  | (Pick<PartyTable, "extensionIds" | "scenarioByExtension"> & {
      lost: string[];
    })
  | null {
  const extensionIds = chosen.extensionIds.filter(id =>
    offered.some(e => e.id === id),
  );
  const scenarios = Object.entries(chosen.scenarioByExtension) as Array<
    [ExtensionId, ExtensionScenarioId]
  >;
  const kept = scenarios.filter(([extension, scenario]) =>
    offered.some(
      e => e.id === extension && e.scenarios.some(s => s.id === scenario),
    ),
  );
  const lost = [
    ...(extensionIds.length < chosen.extensionIds.length
      ? [TABLE_FIELDS.extensionIds.label]
      : []),
    ...(kept.length < scenarios.length
      ? [TABLE_FIELDS.scenarioByExtension.label]
      : []),
  ];

  if (lost.length === 0) {
    return null;
  }

  return {
    extensionIds,
    scenarioByExtension: Object.fromEntries(kept),
    lost,
  };
}

/**
 * A draft whose notice also names what was found missing after it was read.
 * Says nothing more when nothing was resumed.
 */
export function alsoLost<
  D extends { resumed: { lost: string[]; changed: boolean } | null },
>(draft: D, labels: readonly string[]): D {
  if (draft.resumed === null || labels.length === 0) {
    return draft;
  }

  const lost = [...new Set([...draft.resumed.lost, ...labels])];

  return { ...draft, resumed: { ...draft.resumed, lost } };
}
