import { describe, expect, it } from "vitest";

import type { EndCampsSpec, PlayerId } from "@/lib/domain";
import {
  BLANK_CAMPS,
  campOutcome,
  fateLabel,
  lostByAll,
  offeredFates,
  readCamps,
  withCamp,
} from "./end-camps";

const ANN = "p-ann" as PlayerId;
const BOB = "p-bob" as PlayerId;
const CID = "p-cid" as PlayerId;
const TABLE = [ANN, BOB, CID];

const SPEC: EndCampsSpec = {
  camps: [
    { key: "runners", label: "Les fuyards", title: "Victoire des fuyards" },
    {
      key: "hounds",
      label: "Les chiens",
      title: "Victoire des chiens",
      mayBeEmpty: true,
    },
  ],
  fates: [
    { key: "out", label: "Sorti", camp: "runners", onlyIfWon: true },
    { key: "hound", label: "Chien", camp: "hounds" },
    {
      key: "late",
      label: "Chien tardif",
      camp: "hounds",
      onlyIfWon: true,
      teases: ["Un : {name}.", "Deux : {name}, oui {name}.", "Trois : {name}."],
    },
    { key: "lost", label: "Perdu", camp: null },
  ],
};

const keys = (camp: string | null) => offeredFates(SPEC, camp).map(f => f.key);

describe("offeredFates", () => {
  it("offers the fates the winning camp allows, in the game's order", () => {
    expect(keys("runners")).toEqual(["out", "hound", "lost"]);
    expect(keys("hounds")).toEqual(["hound", "late", "lost"]);
  });

  it("offers none before a camp is named, nor for one the game has not", () => {
    expect(keys(null)).toEqual([]);
    expect(keys("cats")).toEqual([]);
  });
});

describe("withCamp", () => {
  it("keeps the fates the other camp offers too, and drops the rest", () => {
    const entry = {
      camp: "hounds",
      fates: { [ANN]: "hound", [BOB]: "late", [CID]: "lost" },
    };

    expect(withCamp(SPEC, entry, "runners")).toEqual({
      camp: "runners",
      fates: { [ANN]: "hound", [CID]: "lost" },
    });
  });
});

describe("readCamps", () => {
  it("crowns the players whose fate belongs to the winning camp", () => {
    const fates = { [ANN]: "late", [BOB]: "lost", [CID]: "hound" };

    expect(readCamps(SPEC, { camp: "hounds", fates }, TABLE)).toEqual({
      winners: [ANN, CID],
      fates: [
        { playerId: ANN, fate: "late" },
        { playerId: BOB, fate: "lost" },
        { playerId: CID, fate: "hound" },
      ],
      complete: true,
      note: null,
    });
  });

  it("makes losers of the other camp's players", () => {
    const fates = { [ANN]: "hound", [BOB]: "out", [CID]: "lost" };

    expect(readCamps(SPEC, { camp: "runners", fates }, TABLE).winners).toEqual([
      BOB,
    ]);
  });

  it("is not complete before a camp is named and everybody has a fate", () => {
    const fates = { [ANN]: "hound", [BOB]: "lost" };

    expect(readCamps(SPEC, BLANK_CAMPS, TABLE).complete).toBe(false);
    expect(readCamps(SPEC, { camp: "hounds", fates }, TABLE)).toMatchObject({
      complete: false,
      note: null,
    });
    // A fate the winning camp does not offer is no answer.
    expect(
      readCamps(
        SPEC,
        { camp: "runners", fates: { ...fates, [CID]: "late" } },
        TABLE,
      ).complete,
    ).toBe(false);
  });

  it("ignores the fate of somebody no longer at the table", () => {
    const fates = { [ANN]: "hound", [BOB]: "lost", [CID]: "hound" };

    expect(
      readCamps(SPEC, { camp: "hounds", fates }, [ANN, BOB]),
    ).toMatchObject({ winners: [ANN], complete: true });
  });

  it("refuses a camp won by nobody, unless it can win empty", () => {
    const fates = { [ANN]: "lost", [BOB]: "lost", [CID]: "lost" };

    expect(readCamps(SPEC, { camp: "runners", fates }, TABLE)).toMatchObject({
      complete: false,
      note: "Il faut au moins un joueur dans le camp vainqueur.",
    });
    expect(readCamps(SPEC, { camp: "hounds", fates }, TABLE)).toMatchObject({
      winners: [],
      complete: true,
      note: "Personne dans le camp vainqueur : toute la table perd.",
    });
  });
});

describe("fateLabel", () => {
  it("names a fate, and says nothing of one it does not know", () => {
    expect(fateLabel(SPEC, "late")).toBe("Chien tardif");
    expect(fateLabel(SPEC, "gone")).toBeNull();
    expect(fateLabel(SPEC, null)).toBeNull();
    expect(fateLabel(SPEC, undefined)).toBeNull();
  });
});

describe("campOutcome", () => {
  const seat = (name: string, endFate: string | null, isWinner = false) => ({
    player: { name },
    endFate,
    isWinner,
  });

  it("names the winning camp and who met which fate", () => {
    const seats = [
      seat("Ann", "out", true),
      seat("Bob", "hound"),
      seat("Cid", "out", true),
    ];

    expect(campOutcome(SPEC, "g1", seats)).toEqual({
      title: "Victoire des fuyards",
      teases: [],
      fates: [
        { key: "out", label: "Sorti", names: ["Ann", "Cid"] },
        { key: "hound", label: "Chien", names: ["Bob"] },
      ],
    });
  });

  it("teases each latecomer with a text of their own, the same every time", () => {
    const seats = [
      seat("Ann", "late", true),
      // « $& » would be read as a pattern by a plain replacement text.
      seat("B$&b", "late", true),
      seat("Cid", "lost"),
    ];
    const told = campOutcome(SPEC, "g1", seats);

    expect(told?.title).toBe("Victoire des chiens");
    expect(told?.teases).toHaveLength(2);
    expect(told?.teases[0]).toContain("Ann");
    expect(told?.teases[1]).toContain("B$&b");
    expect(told?.teases.join()).not.toContain("{name}");
    expect(told?.teases[0].split(" ")[0]).not.toBe(
      told?.teases[1].split(" ")[0],
    );
    expect(campOutcome(SPEC, "g1", seats)).toEqual(told);
  });

  it("draws every text, one party or another", () => {
    const drawn = Array.from(
      { length: 40 },
      (_unused, i) =>
        campOutcome(SPEC, `party-${i}`, [seat("Ann", "late", true)])?.teases[0],
    );

    expect(new Set(drawn).size).toBe(3);
  });

  it("gives the party nobody won to the camp that can win empty", () => {
    const seats = [seat("Ann", "lost"), seat("Bob", "lost")];

    expect(campOutcome(SPEC, "g1", seats)?.title).toBe("Victoire des chiens");
  });

  it("says nothing without camps, without fates, or without a known camp", () => {
    const winner = seat("Ann", "lost", true);

    expect(campOutcome(null, "g1", [winner])).toBeNull();
    expect(campOutcome(SPEC, "g1", [seat("Ann", null, true)])).toBeNull();
    expect(campOutcome(SPEC, "g1", [winner])).toBeNull();
  });
});

describe("lostByAll", () => {
  const lost = [{ isWinner: false }, { isWinner: false }];

  it("is a party won by a camp nobody was in", () => {
    expect(lostByAll(SPEC, lost)).toBe(true);
    expect(lostByAll(SPEC, [...lost, { isWinner: true }])).toBe(false);
  });

  it("says nothing of a game without camps", () => {
    expect(lostByAll(null, lost)).toBe(false);
    expect(lostByAll(undefined, lost)).toBe(false);
  });
});
