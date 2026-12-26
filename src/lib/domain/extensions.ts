import type { ScenarioSpec } from "@/lib/catan/scenario-spec";

import type { ScoreSheetItem } from "./boardgame";
import type { FieldSpec } from "./config";
import type { BoardgameId, ExtensionId, ExtensionScenarioId } from "./ids";
import type { RoundGoal } from "./round-goal";

/** What an extension changes in a base game's scoresheet. */
export interface ScoringDelta {
  appendSheet?: ScoreSheetItem[];
  /**
   * The keys of the base sheet's lines the extension takes away — « Pion
   * Darwin », which Correspondances no longer scores. A line in a subsection
   * goes too, and a subsection left with none goes with it.
   */
  removeSheet?: string[];
}

/** One scenario of a scenario-based extension (e.g. a Catan Marins scenario). */
export interface ExtensionScenario {
  id: ExtensionScenarioId;
  extensionId: ExtensionId;
  name: string;
  /** Hard-coded base score to reach (read-only in the app), or null. */
  targetScore: number | null;
  /**
   * Printed in the rulebook, as opposed to invented in the scenario editor. Its
   * map can be drawn and corrected like any other, but the scenario belongs to
   * the rules: the app never deletes it.
   */
  isOfficial: boolean;
  /** The board the scenario is drawn from, once someone has drawn it. */
  boardSpec: ScenarioSpec | null;
  sortOrder: number;
}

/**
 * An extension as it reads on a game already played with it: its name and, when
 * it is organised in scenarios, the one played. Everything else about it — its
 * config fields, its scoring — was folded into the game at launch and has no
 * business in a list.
 */
export interface PlayedExtension {
  name: string;
  scenarioName: string | null;
}

/** A scenario the editor creates: everything but the id the database mints. */
export interface NewExtensionScenario {
  extensionId: ExtensionId;
  name: string;
  targetScore: number | null;
  boardSpec: ScenarioSpec;
  sortOrder: number;
}

/** What the editor may change on an existing scenario. */
export interface ExtensionScenarioUpdate {
  name: string;
  targetScore: number | null;
  boardSpec: ScenarioSpec;
}

/**
 * An extension of a base boardgame. Several can be active on one played game and
 * **compose**: their `configFields` merge onto the base config template (by
 * key), their `scoringDelta` appends lines to the base scoresheet (or takes
 * some away), and their `targetModifier` raises the win target (never lowers it). Scenario-based
 * extensions (Marins) set the base target on the chosen scenario instead.
 */
export interface Extension {
  id: ExtensionId;
  baseGameId: BoardgameId;
  /**
   * Stable handle for the extensions the code has to recognise by itself — the
   * board generator draws `catan-marins` scenarios. Null on the rest, which are
   * pure data the app never names.
   */
  key: string | null;
  name: string;
  configFields: FieldSpec[];
  scoringDelta: ScoringDelta | null;
  /**
   * End-of-stage goal tiles this extension adds to the base game's catalogue
   * (Wingspan - Océanie). Empty for every other extension.
   */
  roundGoals: RoundGoal[];
  /** Additive, non-negative modifier to the win target. */
  targetModifier: number;
  hasScenarios: boolean;
  changesBoard: boolean;
  isActive: boolean;
  sortOrder: number;
  /** The scenarios, ordered; empty unless `hasScenarios`. */
  scenarios: ExtensionScenario[];
}
