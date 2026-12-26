import { describe, expect, it } from "vitest";

import type { TieBreakRule } from "@/lib/domain";

import {
  cleanTieBreakRules,
  lacksLine,
  newTieBreakRule,
  tieBreakLineError,
} from "./tie-break-rules";

const ask = (over: Partial<TieBreakRule> = {}): TieBreakRule => ({
  key: "k1",
  label: "Le plus de jetons nature",
  direction: "highest",
  source: "ask",
  ...over,
});

describe("newTieBreakRule", () => {
  it("starts unnamed, on a value the table gives", () => {
    const rule = newTieBreakRule();

    expect(rule.label).toBe("");
    expect(rule.source).toBe("ask");
    expect(rule.direction).toBe("highest");
    expect(rule.key).toMatch(/^[0-9a-f]{8}$/);
  });
});

describe("cleanTieBreakRules", () => {
  it("trims the label and the hint", () => {
    const rules = cleanTieBreakRules([
      ask({ label: "  Le plus de nourriture  ", help: "  Jetons restants  " }),
    ]);

    expect(rules).toEqual([
      {
        key: "k1",
        label: "Le plus de nourriture",
        direction: "highest",
        source: "ask",
        help: "Jetons restants",
      },
    ]);
  });

  it("drops a rule left unnamed", () => {
    expect(cleanTieBreakRules([ask({ label: "   " })])).toEqual([]);
  });

  it("leaves out a hint nobody typed", () => {
    const rules = cleanTieBreakRules([ask({ help: "   " })]);

    expect(rules[0]).not.toHaveProperty("help");
  });

  it("leaves out a hint that was never set at all", () => {
    const rules = cleanTieBreakRules([ask()]);

    expect(rules[0]).not.toHaveProperty("help");
  });

  it("ranks on the highest value when no direction was chosen", () => {
    const rules = cleanTieBreakRules([ask({ direction: undefined })]);

    expect(rules[0].direction).toBe("highest");
  });

  it("keeps a rule that ranks on the lowest value", () => {
    const rules = cleanTieBreakRules([
      ask({ label: "Le moins de cartes révélées", direction: "lowest" }),
    ]);

    expect(rules[0].direction).toBe("lowest");
  });

  it("asks nothing for a rule the app already knows, and favours the turn holder", () => {
    const rules = cleanTieBreakRules([
      ask({
        label: "Celui dont c'est le tour",
        source: "currentTurn",
        direction: "lowest",
        help: "Sans objet",
      }),
    ]);

    expect(rules).toEqual([
      {
        key: "k1",
        label: "Celui dont c'est le tour",
        direction: "highest",
        source: "currentTurn",
      },
    ]);
  });

  it("asks nothing either for the last manche's points", () => {
    const rules = cleanTieBreakRules([
      ask({ label: "Dernière donne", source: "lastStage", help: "Sans objet" }),
    ]);

    expect(rules).toEqual([
      {
        key: "k1",
        label: "Dernière donne",
        direction: "highest",
        source: "lastStage",
      },
    ]);
  });

  it("asks nothing for a line of the sheet, and keeps which line", () => {
    const rules = cleanTieBreakRules(
      [
        ask({
          label: "  Le plus de PV en Théories ",
          source: "category",
          category: "theories",
          direction: "lowest",
          help: "Sans objet",
        }),
      ],
      ["decouvertes", "theories"],
    );

    expect(rules).toEqual([
      {
        key: "k1",
        label: "Le plus de PV en Théories",
        direction: "highest",
        source: "category",
        category: "theories",
      },
    ]);
  });

  it("drops a sheet-line rule whose line is not on the sheet any more", () => {
    const rule = ask({ source: "category", category: "theories" });

    expect(cleanTieBreakRules([rule], ["decouvertes"])).toEqual([]);
    // A game no longer scored on a sheet has no line to rank on at all.
    expect(cleanTieBreakRules([rule])).toEqual([]);
  });

  it("drops a sheet-line rule that names no line", () => {
    expect(
      cleanTieBreakRules([ask({ source: "category" })], ["theories"]),
    ).toEqual([]);
  });

  it("forgets the line of a rule moved to another source", () => {
    const [asked, turn] = cleanTieBreakRules(
      [
        ask({ category: "theories" }),
        ask({ key: "k2", source: "currentTurn", category: "theories" }),
      ],
      ["theories"],
    );

    expect(asked).not.toHaveProperty("category");
    expect(turn).not.toHaveProperty("category");
  });

  it("keeps the order, which is the order the rules are applied in", () => {
    const rules = cleanTieBreakRules([
      ask({ key: "a", label: "Premier" }),
      ask({ key: "b", label: "  " }),
      ask({ key: "c", label: "Second" }),
    ]);

    expect(rules.map(r => r.key)).toEqual(["a", "c"]);
  });
});

describe("tieBreakLineError", () => {
  const onLine = ask({
    label: " Le plus de PV en Théories ",
    source: "category",
    category: "theories",
  });

  it("lets a rule on a line of the sheet through", () => {
    expect(tieBreakLineError([ask(), onLine], ["theories"])).toBeNull();
  });

  it("names a rule whose line is gone, or was never chosen", () => {
    const message =
      "La règle de départage « Le plus de PV en Théories » n'a pas de ligne de la feuille : choisis-en une, ou une autre valeur comparée.";

    expect(tieBreakLineError([onLine], ["decouvertes"])).toBe(message);
    expect(
      tieBreakLineError([{ ...onLine, category: undefined }], ["theories"]),
    ).toBe(message);
  });

  it("asks for another source when the game has no sheet any more", () => {
    expect(tieBreakLineError([onLine], [])).toBe(
      "La règle de départage « Le plus de PV en Théories » porte sur une ligne de la feuille, mais ce jeu n'est plus compté par catégories : choisis une autre valeur comparée.",
    );
  });

  it("ignores an unnamed rule, which is dropped anyway", () => {
    expect(tieBreakLineError([{ ...onLine, label: "  " }], [])).toBeNull();
  });
});

describe("lacksLine", () => {
  it("only concerns a rule ranking on a line", () => {
    expect(lacksLine(ask(), [])).toBe(false);
  });
});
