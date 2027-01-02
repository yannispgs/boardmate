import { describe, expect, it } from "vitest";

import type { MilestoneClaim, MilestoneSpec, PlayerId } from "@/lib/domain";
import {
  drawChoices,
  drawnMilestone,
  milestonePoints,
  milestonePrefill,
  milestoneRows,
  milestonesLeft,
  milestoneWords,
  nameIssue,
  offeredMilestones,
} from "./milestones";

const ANA = "ana" as PlayerId;
const BEN = "ben" as PlayerId;

const SPEC: MilestoneSpec = {
  label: "Jalon",
  points: 5,
  max: 3,
  scoreKey: "jalons",
  catalogue: [
    {
      key: "terraformeur",
      label: "Terraformeur",
      hint: "NT d'au moins 35",
      icon: "terraforming",
      color: "#e2703a",
    },
    {
      key: "maire",
      label: "Maire",
      hint: "Posséder 3 cités",
      icon: "pas-un",
      color: "red; background: url(x)",
    },
    { key: "jardinier", label: "Jardinier", hint: "Posséder 3 espaces verts" },
    { key: "batisseur", label: "Bâtisseur", hint: "8 tags Construction" },
    { key: "planificateur", label: "Planificateur", hint: "16 cartes en main" },
  ],
};

/** The same spec, with one milestone wearing the colour under test. */
function shortHex(color: string): MilestoneSpec {
  return {
    ...SPEC,
    catalogue: [{ key: "seul", label: "Seul", hint: "—", icon: "star", color }],
  };
}

function claim(playerId: PlayerId, milestoneKey: string): MilestoneClaim {
  return { playerId, milestoneKey, stage: 1 };
}

describe("milestoneRows", () => {
  it("offers every milestone of the catalogue, in the rulebook's order", () => {
    const rows = milestoneRows(SPEC, []);

    expect(rows.map(r => r.key)).toEqual([
      "terraformeur",
      "maire",
      "jardinier",
      "batisseur",
      "planificateur",
    ]);
    expect(rows.every(r => r.open)).toBe(true);
    expect(rows.every(r => r.claimedBy === null)).toBe(true);
  });

  it("carries each milestone's name and condition through", () => {
    const [first] = milestoneRows(SPEC, []);

    expect(first.label).toBe("Terraformeur");
    expect(first.hint).toBe("NT d'au moins 35");
    expect(first.icon).toBe("terraforming");
    expect(first.color).toBe("#e2703a");
  });

  it("drops a drawing the app doesn't ship, rather than rendering a hole", () => {
    const rows = milestoneRows(SPEC, []);

    expect(rows.find(r => r.key === "maire")?.icon).toBeNull();
    expect(rows.find(r => r.key === "jardinier")?.icon).toBeNull();
  });

  it("lets nothing but a plain hex colour reach the panel", () => {
    const rows = milestoneRows(SPEC, []);

    // The catalogue is JSONB, so it can hold anything a hand-edited row left.
    expect(rows.find(r => r.key === "maire")?.color).toBeNull();
    expect(rows.find(r => r.key === "jardinier")?.color).toBeNull();
    expect(milestoneRows(shortHex("#0a0"), [])[0].color).toBe("#0a0");
    expect(milestoneRows(shortHex("#gggggg"), [])[0].color).toBeNull();
    expect(milestoneRows(shortHex("rebeccapurple"), [])[0].color).toBeNull();
  });

  it("names the claimer and closes what is taken", () => {
    const rows = milestoneRows(SPEC, [claim(ANA, "maire")]);
    const maire = rows.find(r => r.key === "maire");

    expect(maire?.claimedBy).toBe(ANA);
    expect(maire?.open).toBe(false);
  });

  it("leaves the others open while the game has claims left", () => {
    const rows = milestoneRows(SPEC, [claim(ANA, "maire")]);

    expect(rows.filter(r => r.open)).toHaveLength(4);
  });

  it("closes every free milestone once the last claim is spent", () => {
    const rows = milestoneRows(SPEC, [
      claim(ANA, "maire"),
      claim(BEN, "jardinier"),
      claim(ANA, "batisseur"),
    ]);

    expect(rows.filter(r => r.open)).toHaveLength(0);
    // Taken is not the same as closed-because-full: the claimers are still read.
    expect(rows.filter(r => r.claimedBy !== null)).toHaveLength(3);
  });

  it("stays closed if more claims exist than the rules allow", () => {
    const rows = milestoneRows(SPEC, [
      claim(ANA, "maire"),
      claim(BEN, "jardinier"),
      claim(ANA, "batisseur"),
      claim(BEN, "terraformeur"),
    ]);

    expect(rows.filter(r => r.open)).toHaveLength(0);
  });

  it("ignores a claim on a milestone the catalogue no longer offers", () => {
    const rows = milestoneRows(SPEC, [claim(ANA, "hellas-generateur")]);

    expect(rows.filter(r => r.claimedBy !== null)).toHaveLength(0);
    // It still counts against the game's total: it was really taken.
    expect(rows.filter(r => r.open)).toHaveLength(5);
  });
});

describe("milestonesLeft", () => {
  it("counts the whole allowance before anything is taken", () => {
    expect(milestonesLeft(SPEC, [])).toBe(3);
  });

  it("counts down as they go", () => {
    expect(milestonesLeft(SPEC, [claim(ANA, "maire")])).toBe(2);
  });

  it("never goes below zero", () => {
    const claims = [
      claim(ANA, "maire"),
      claim(BEN, "jardinier"),
      claim(ANA, "batisseur"),
      claim(BEN, "terraformeur"),
    ];

    expect(milestonesLeft(SPEC, claims)).toBe(0);
  });
});

describe("milestonePoints", () => {
  it("gives nobody anything when nothing is claimed", () => {
    expect(milestonePoints(SPEC, [])).toEqual(new Map());
  });

  it("pays each milestone at the spec's rate", () => {
    const points = milestonePoints(SPEC, [claim(ANA, "maire")]);

    expect(points.get(ANA)).toBe(5);
  });

  it("adds up a player's milestones", () => {
    const points = milestonePoints(SPEC, [
      claim(ANA, "maire"),
      claim(ANA, "batisseur"),
      claim(BEN, "jardinier"),
    ]);

    expect(points.get(ANA)).toBe(10);
    expect(points.get(BEN)).toBe(5);
  });

  it("leaves out a player holding none, rather than paying them zero", () => {
    const points = milestonePoints(SPEC, [claim(ANA, "maire")]);

    expect(points.has(BEN)).toBe(false);
  });
});

describe("milestonePrefill", () => {
  it("fills nothing when nothing was recorded", () => {
    expect(milestonePrefill(SPEC, [])).toEqual({});
  });

  it("writes each claimer's total under the sheet's milestone line", () => {
    const prefill = milestonePrefill(SPEC, [
      claim(ANA, "maire"),
      claim(ANA, "batisseur"),
      claim(BEN, "jardinier"),
    ]);

    expect(prefill).toEqual({
      [ANA]: { jalons: "10" },
      [BEN]: { jalons: "5" },
    });
  });

  it("follows the spec's own key, so a reworded sheet still lands", () => {
    const renamed = { ...SPEC, scoreKey: "milestones" };
    const prefill = milestonePrefill(renamed, [claim(ANA, "maire")]);

    expect(prefill[ANA]).toEqual({ milestones: "5" });
  });
});

/** Everdell's shape: two basics, and special ones of which a party draws two. */
const EVENTS: MilestoneSpec = {
  label: "Événement",
  points: 3,
  max: 4,
  draw: 2,
  scoreKey: "evenements",
  catalogue: [
    { key: "base-production", label: "4 cartes Production", hint: "—" },
    { key: "base-voyageur", label: "3 cartes Voyageur", hint: "—", points: 2 },
    {
      key: "special-veillee",
      label: "Veillée",
      hint: "Une auberge",
      points: 5,
      drawn: true,
    },
    { key: "special-etoiles", label: "Étoiles", hint: "", drawn: true },
    {
      key: "special-bal",
      label: "Bal",
      hint: "",
      points: 0,
      drawn: true,
    },
  ],
};

describe("offeredMilestones", () => {
  it("leaves a game that draws nothing exactly as it is", () => {
    expect(offeredMilestones(SPEC, ["maire"], [])).toBe(SPEC);
  });

  it("offers the basics alone until something is drawn", () => {
    const offered = offeredMilestones(EVENTS, [], []);

    expect(offered.catalogue.map(m => m.key)).toEqual([
      "base-production",
      "base-voyageur",
    ]);
    // The badge counts what is on the table, not what could be.
    expect(offered.max).toBe(2);
  });

  it("adds the ones drawn, and keeps a claimed one whatever the draw says", () => {
    const offered = offeredMilestones(
      EVENTS,
      ["special-veillee"],
      [claim(ANA, "special-bal")],
    );

    expect(offered.catalogue.map(m => m.key)).toEqual([
      "base-production",
      "base-voyageur",
      "special-veillee",
      "special-bal",
    ]);
    expect(offered.max).toBe(4);
  });
});

describe("drawChoices", () => {
  it("lists the special ones only, by name", () => {
    const choices = drawChoices(EVENTS, [], []);

    expect(choices.map(c => c.label)).toEqual(["Bal", "Étoiles", "Veillée"]);
    expect(choices.map(c => c.points)).toEqual([0, 3, 5]);
    expect(choices.every(c => c.open && !c.picked)).toBe(true);
  });

  it("closes the others once the draw is full, and lets a picked one go", () => {
    const choices = drawChoices(EVENTS, ["special-bal", "special-veillee"], []);

    expect(choices.map(c => [c.picked, c.open])).toEqual([
      [true, true],
      [false, false],
      [true, true],
    ]);
  });

  it("keeps on the table one that somebody holds", () => {
    const [bal] = drawChoices(
      EVENTS,
      ["special-bal"],
      [claim(ANA, "special-bal")],
    );

    expect(bal).toMatchObject({ picked: true, claimed: true, open: false });
  });

  it("has nothing to pick in a game that draws nothing", () => {
    expect(drawChoices(SPEC, [], [])).toEqual([]);
    expect(
      drawChoices({ ...EVENTS, draw: undefined }, [], []).some(c => c.open),
    ).toBe(false);
  });
});

describe("a milestone typed in by the table", () => {
  const listed = (key: string, label: string) => ({ key, label, hint: "" });

  it("is filed under its name, trimmed", () => {
    expect(
      drawnMilestone({ label: " Fête d'été ", hint: " 2 fous ", points: 4 }, [
        listed("special-bal", "Bal"),
      ]),
    ).toEqual({
      key: "special-fete-d-ete",
      label: "Fête d'été",
      hint: "2 fous",
      points: 4,
    });
  });

  it("gets a key of its own when a renamed one kept that of its name", () => {
    const catalogue = [
      listed("special-bal", "Grand bal"),
      listed("special-bal-2", "Petit bal"),
    ];

    expect(nameIssue("Bal", catalogue)).toBeNull();
    expect(
      drawnMilestone({ label: "Bal", hint: "", points: 4 }, catalogue).key,
    ).toBe("special-bal-3");
  });

  it("needs a name, and not that of another one", () => {
    const catalogue = [listed("special-fete", "Fête"), listed("b", "Bal")];

    expect(nameIssue(" ! ", catalogue)).toBe("empty");
    expect(nameIssue("fete", catalogue)).toBe("taken");
    expect(nameIssue("Fêtes", catalogue)).toBeNull();
  });

  it("may keep its own name when it is put right", () => {
    const catalogue = [listed("special-fete", "Fête"), listed("b", "Bal")];

    expect(nameIssue("Fete", catalogue, "special-fete")).toBeNull();
    expect(nameIssue("Bal", catalogue, "special-fete")).toBe("taken");
  });
});

describe("milestoneWords", () => {
  it("puts the right article before the game's own word", () => {
    expect(milestoneWords("Jalon")).toEqual({
      one: "jalon",
      the: "le jalon",
      this: "ce jalon",
    });
    expect(milestoneWords("Événement")).toEqual({
      one: "événement",
      the: "l'événement",
      this: "cet événement",
    });
  });
});

describe("points that differ from one milestone to the next", () => {
  const claims: MilestoneClaim[] = [
    claim(ANA, "base-voyageur"),
    claim(ANA, "base-production"),
    { ...claim(BEN, "special-bal"), points: 7 },
  ];

  it("reads each row at its own worth, a claim's own points first", () => {
    const rows = milestoneRows(EVENTS, claims);

    expect(rows.map(r => r.points)).toEqual([3, 2, 5, 3, 7]);
    expect(rows.map(r => r.drawn)).toEqual([false, false, true, true, true]);
  });

  it("adds them up on the sheet the same way", () => {
    expect(milestonePrefill(EVENTS, claims)).toEqual({
      [ANA]: { evenements: "5" },
      [BEN]: { evenements: "7" },
    });
  });

  it("keeps a claim brought down to zero at zero", () => {
    const points = milestonePoints(EVENTS, [
      { ...claim(ANA, "special-veillee"), points: 0 },
    ]);

    expect(points.get(ANA)).toBe(0);
  });
});
