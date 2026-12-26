/**
 * Authoring a boardgame's secondary rules — the ones that separate players tied
 * on the final score.
 *
 * These used to be typed straight into migrations, on the grounds that a
 * rulebook is not a preference. The games the table actually adds are entered
 * in the app though, so a rule that can only be written in SQL is a rule those
 * games never get: they end on a shared victory the rulebook does not grant.
 * What follows is the tidying the editor needs to turn half-typed rows into a
 * spec worth saving.
 *
 * Pure: no vendor types, unit-tested.
 */

import type { TieBreakRule } from "@/lib/domain";

import { newEditorKey } from "./editor-key";

/** An empty rule, ready to be filled in. Ranks on a value the table gives. */
export function newTieBreakRule(): TieBreakRule {
  return {
    key: newEditorKey(),
    label: "",
    direction: "highest",
    source: "ask",
  };
}

/**
 * The rules as they deserve to be saved: labels and hints trimmed, unnamed
 * rules dropped, and the fields a source makes meaningless left out.
 *
 * A rule the app answers itself asks the table for nothing, so it carries no
 * hint and ranks the highest first: the player holding the turn
 * (`currentTurn`), the most points on the last manche (`lastStage`) or on a
 * line of the scoresheet (`category`). Order is kept: it *is* the order the
 * rules are applied in.
 *
 * A `category` rule keeps the line it ranks on, and only while that line is
 * one of the sheet's (`lines`, its keys — empty for a game not scored on
 * one): a rule pointing at a line that was removed, or at no line at all, is
 * dropped, since it could never rank anybody. The form refuses to save such a
 * rule in the first place ({@link tieBreakLineError}), so the table is told
 * rather than losing it unseen.
 */
export function cleanTieBreakRules(
  rules: readonly TieBreakRule[],
  lines: readonly string[] = [],
): TieBreakRule[] {
  const clean: TieBreakRule[] = [];

  for (const rule of rules) {
    const label = rule.label.trim();

    if (label === "") {
      continue;
    }

    if (rule.source === "category") {
      if (rule.category !== undefined && lines.includes(rule.category)) {
        clean.push({
          key: rule.key,
          label,
          direction: "highest",
          source: "category",
          category: rule.category,
        });
      }

      continue;
    }

    if (rule.source !== "ask") {
      clean.push({
        key: rule.key,
        label,
        direction: "highest",
        source: rule.source,
      });

      continue;
    }

    const help = rule.help?.trim() ?? "";

    clean.push({
      key: rule.key,
      label,
      direction: rule.direction ?? "highest",
      source: "ask",
      ...(help === "" ? {} : { help }),
    });
  }

  return clean;
}

/**
 * Whether a named `category` rule ranks on a line the sheet does not have —
 * none chosen, a line removed since, or a game no longer scored by categories
 * (`lines` then empty).
 */
export function lacksLine(
  rule: TieBreakRule,
  lines: readonly string[],
): boolean {
  return (
    rule.source === "category" &&
    rule.label.trim() !== "" &&
    (rule.category === undefined || !lines.includes(rule.category))
  );
}

/**
 * What stops the rules from being saved, or null: a sheet-line rule with no
 * line of the sheet to rank on, named so the table finds it. Saved anyway, it
 * would be dropped without a word — a rule the rulebook has, silently gone.
 */
export function tieBreakLineError(
  rules: readonly TieBreakRule[],
  lines: readonly string[],
): string | null {
  const lost = rules.find(rule => lacksLine(rule, lines));

  if (lost === undefined) {
    return null;
  }

  const rule = `La règle de départage « ${lost.label.trim()} »`;

  // No sheet at all: there is no line to pick, only another source.
  return lines.length === 0
    ? `${rule} porte sur une ligne de la feuille, mais ce jeu n'est plus compté par catégories : choisis une autre valeur comparée.`
    : `${rule} n'a pas de ligne de la feuille : choisis-en une, ou une autre valeur comparée.`;
}
