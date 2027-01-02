import { describe, expect, it } from "vitest";

import type {
  BoardgameId,
  ConfigId,
  Extension,
  ExtensionId,
  ExtensionScenarioId,
  PlayerId,
} from "@/lib/domain";

import type { DraftFields } from "./form-draft";
import {
  alsoLost,
  BLANK_NEW_PARTY,
  blankFinishedParty,
  type FinishedParty,
  finishedPartyFields,
  fitFinishedParty,
  fitNewParty,
  type NewParty,
  newPartyFields,
  orderedStageScores,
  SCORE_CORRECTION_FIELDS,
  TIME_CORRECTION_FIELDS,
  withoutRetired,
} from "./party-draft";

const GAME = "game" as BoardgameId;
const ADA = "ada" as PlayerId;
const BOB = "bob" as PlayerId;
const SEA = "sea" as ExtensionId;
const CITY = "city" as ExtensionId;
const ISLES = "isles" as ExtensionScenarioId;

/** Whether every field of `value` passes its own schema. */
function passes<V extends object>(fields: DraftFields<V>, value: V): boolean {
  return Object.keys(fields).every(name => {
    const key = name as keyof V;

    return fields[key].schema.safeParse(value[key]).success;
  });
}

const FINISHED: FinishedParty = {
  ...blankFinishedParty("2027-01-01"),
  boardgameId: GAME,
  playerIds: [ADA, BOB],
  piles: { pile0: 2 },
  winnerIds: [ADA],
};

const NEW_PARTY: NewParty = {
  ...BLANK_NEW_PARTY,
  step: 4,
  boardgameId: GAME,
  configId: "config" as ConfigId,
  playerIds: [ADA, BOB],
};

const TWO_UP = { minPlayers: 2, maxPlayers: 4 };

describe("the fields of a party's drafts", () => {
  it("take a past party as the form writes it", () => {
    const value: FinishedParty = {
      ...FINISHED,
      entryMode: "detail",
      totals: { ada: "3" },
      catRaw: { ada: { wool: "2" } },
      extensionIds: [SEA],
      scenarioByExtension: { [SEA]: ISLES },
      picks: [{ goalKey: "eggs", goalParams: { nest: "bowl" } }],
      stageRaw: { ada: { "stage-1": "4" } },
      teams: { key: "k", teamOf: { [ADA]: 1 } },
      camps: { camp: "hounds", fates: { [ADA]: "late" } },
      mancheMode: "detail",
      manches: [{ key: 0, manche: { ada: { points: null, cleared: true } } }],
      betManches: [{ key: 1, manche: { ada: { points: 5, hedged: false } } }],
    };

    expect(passes(finishedPartyFields([GAME]), value)).toBe(true);
  });

  it("refuse a game no longer on offer", () => {
    const { schema } = finishedPartyFields([]).boardgameId;

    expect(schema.safeParse(GAME).success).toBe(false);
    expect(schema.safeParse(null).success).toBe(true);
  });

  it("take the funnel, and no step it does not have", () => {
    const fields = newPartyFields([GAME]);

    expect(passes(fields, { ...NEW_PARTY, edits: { winTarget: 5 } })).toBe(
      true,
    );
    expect(fields.step.schema.safeParse(5).success).toBe(false);
  });

  it("take both corrections", () => {
    expect(
      passes(SCORE_CORRECTION_FIELDS, {
        entryMode: "total",
        totals: {},
        catRaw: {},
        piles: {},
        stageScores: [{ stage: 1, playerId: ADA, points: 3 }],
        picked: null,
      }),
    ).toBe(true);
    expect(
      passes(TIME_CORRECTION_FIELDS, {
        start: "2027-01-01T10:00",
        mode: "turns",
        total: "1:00",
        lengths: { turn: "0:30" },
      }),
    ).toBe(true);
  });
});

describe("orderedStageScores", () => {
  it("orders by manche, then by player", () => {
    const lines = [
      { stage: 2, playerId: ADA, points: 1 },
      { stage: 1, playerId: BOB, points: 2 },
      { stage: 1, playerId: ADA, points: 3 },
    ];

    expect(orderedStageScores(lines).map(line => line.points)).toEqual([
      3, 2, 1,
    ]);
    expect(lines[0].points).toBe(1);
  });
});

describe("fitFinishedParty", () => {
  it("leaves a party whose players are all there", () => {
    expect(fitFinishedParty(FINISHED, [ADA, BOB])).toEqual({
      value: FINISHED,
      lost: [],
    });
  });

  it("keeps those left, and drops what hangs off the seats", () => {
    expect(fitFinishedParty(FINISHED, [BOB])).toEqual({
      value: { ...FINISHED, playerIds: [BOB], piles: {}, winnerIds: null },
      lost: ["Joueurs"],
    });
  });
});

describe("fitNewParty", () => {
  it("resumes the recap of a table the game can be dealt to", () => {
    expect(fitNewParty(NEW_PARTY, [ADA, BOB], TWO_UP)).toEqual({
      value: NEW_PARTY,
      lost: [],
    });
    expect(
      fitNewParty(NEW_PARTY, [ADA, BOB], {
        minPlayers: null,
        maxPlayers: null,
      }).value.step,
    ).toBe(4);
  });

  it("goes back to the players once one of them is gone", () => {
    const { value, lost } = fitNewParty(NEW_PARTY, [ADA], TWO_UP);

    expect(value).toMatchObject({ step: 3, playerIds: [ADA] });
    expect(lost).toEqual(["Joueurs"]);
  });

  it("goes back to the players when the game takes another count", () => {
    for (const game of [
      { minPlayers: 3, maxPlayers: null },
      { minPlayers: null, maxPlayers: 1 },
    ]) {
      expect(fitNewParty(NEW_PARTY, [ADA, BOB], game).value.step).toBe(3);
    }
  });

  it("keeps an earlier step as it is", () => {
    const picking = { ...NEW_PARTY, step: 2 as const };

    expect(fitNewParty(picking, [], TWO_UP).value.step).toBe(2);
  });

  it("starts over without its game", () => {
    expect(fitNewParty(NEW_PARTY, [ADA], undefined)).toEqual({
      value: BLANK_NEW_PARTY,
      lost: ["Joueurs"],
    });
  });
});

describe("withoutRetired", () => {
  const offered = [{ id: SEA, scenarios: [{ id: ISLES }] }] as Extension[];

  it("says nothing when all is still offered", () => {
    expect(
      withoutRetired(
        { extensionIds: [SEA], scenarioByExtension: { [SEA]: ISLES } },
        offered,
      ),
    ).toBeNull();
  });

  it("drops a retired extension with its scenario", () => {
    expect(
      withoutRetired(
        {
          extensionIds: [SEA, CITY],
          scenarioByExtension: { [CITY]: ISLES },
        },
        offered,
      ),
    ).toEqual({
      extensionIds: [SEA],
      scenarioByExtension: {},
      lost: ["Extensions", "Scénario"],
    });
  });

  it("drops a deleted scenario alone", () => {
    expect(
      withoutRetired(
        {
          extensionIds: [SEA],
          scenarioByExtension: { [SEA]: "gone" as ExtensionScenarioId },
        },
        offered,
      ),
    ).toEqual({
      extensionIds: [SEA],
      scenarioByExtension: {},
      lost: ["Scénario"],
    });
  });
});

describe("alsoLost", () => {
  const resumed = { resumed: { lost: ["Jeu"], changed: false } };

  it("adds each label once", () => {
    expect(alsoLost(resumed, ["Joueurs", "Jeu"]).resumed?.lost).toEqual([
      "Jeu",
      "Joueurs",
    ]);
  });

  it("leaves the draft alone with nothing to add, or nothing resumed", () => {
    const fresh: { resumed: { lost: string[]; changed: boolean } | null } = {
      resumed: null,
    };

    expect(alsoLost(resumed, [])).toBe(resumed);
    expect(alsoLost(fresh, ["Jeu"])).toBe(fresh);
  });
});
