import { describe, expect, it } from "vitest";

import type { GameId, PlayerId } from "@/lib/domain";
import { pilesFor } from "@/lib/game/pair-scoring";
import { z } from "@/lib/zod";

import {
  cellValues,
  countDraftForm,
  countDraftPrefix,
  draftFields,
  gridCells,
  pileFields,
  pilesFromValues,
  pileValues,
  playerFields,
  playerMap,
  playerValues,
  stageDraftPrefix,
  withCells,
} from "./count-draft";

const GAME = "g1" as GameId;
const ANN = { id: "ann" as PlayerId, name: "Ann" };
const BOB = { id: "bob" as PlayerId, name: "Bob" };
const CLEO = { id: "cleo" as PlayerId, name: "Cléo" };

describe("the forms of a count", () => {
  it("are all under the party's own prefix", () => {
    expect(countDraftForm(GAME, "sheet")).toBe("count.g1.sheet");
    expect(countDraftForm(GAME, "stage.2.fix")).toBe("count.g1.stage.2.fix");
    expect(countDraftPrefix(GAME)).toBe("count.g1.");
  });

  it("keep a manche apart from those whose number starts the same", () => {
    expect(
      countDraftForm(GAME, "stage.10.close").startsWith(
        stageDraftPrefix(GAME, 1),
      ),
    ).toBe(false);
    expect(
      countDraftForm(GAME, "stage.1.close").startsWith(
        stageDraftPrefix(GAME, 1),
      ),
    ).toBe(true);
  });
});

describe("fields by player", () => {
  it("describes one field per entry, all holding the same thing", () => {
    const schema = z.number();

    expect(draftFields([["a", "A"]], schema)).toEqual({
      a: { label: "A", schema },
    });
    expect(
      playerFields("points", [ANN], name => `Points de ${name}`, schema),
    ).toEqual({ "points.ann": { label: "Points de Ann", schema } });
  });

  it("lays a map flat and reads it back, players with nothing left out", () => {
    const values = playerValues("points", [ANN, BOB], { ann: 0 });

    expect(values).toEqual({ "points.ann": 0 });
    expect(playerMap("points", [ANN, BOB], values)).toEqual({ ann: 0 });
  });
});

describe("the cells of a sheet", () => {
  const categories = [
    { key: "birds", label: "Oiseaux" },
    { key: "goals", label: "Objectifs" },
  ];
  const cells = gridCells([ANN, BOB], categories, ["goals"]);

  it("leaves the read-only lines out", () => {
    expect(cells.map(c => [c.name, c.label])).toEqual([
      ["ann.birds", "Ann — Oiseaux"],
      ["bob.birds", "Bob — Oiseaux"],
    ]);
    expect(gridCells([ANN], categories)).toHaveLength(2);
  });

  it("reads what is typed, and puts it back beside the rest", () => {
    const raw = { ann: { birds: "12", goals: "5" } };

    expect(cellValues(raw, cells)).toEqual({
      "ann.birds": "12",
      "bob.birds": "",
    });
    expect(withCells(raw, cells, { "ann.birds": "7" })).toEqual({
      ann: { birds: "7", goals: "5" },
      bob: { birds: "" },
    });
  });
});

describe("the piles of a ring", () => {
  const seats = [ANN, BOB, CLEO];
  const ring = (players: typeof seats) =>
    pileFields(pilesFor(players.map(p => p.id)), players);
  const [first, second, third] = pilesFor(seats.map(p => p.id));
  const typed = { [first.key]: 4, [third.key]: 9 };

  it("keeps each pile under the two who share it", () => {
    const kept = pileValues(typed, ring(seats));

    expect(kept).toEqual({ "ann+bob": 4, "ann+cleo": 9 });
    expect(pilesFromValues(kept, ring(seats))).toEqual(typed);
    expect(ring(seats)[1].label).toBe("Tas entre Bob et Cléo");
  });

  it("follows the pairs when the table is reseated", () => {
    const moved = ring([BOB, ANN, CLEO]);

    expect(pilesFromValues(pileValues(typed, ring(seats)), moved)).toEqual({
      [first.key]: 4,
      [second.key]: 9,
    });
  });

  it("tells the two piles of a table of two apart by direction", () => {
    expect(ring([ANN, BOB]).map(f => f.name)).toEqual(["ann+bob", "bob+ann"]);
  });
});
