import { describe, expect, it } from "vitest";

import { scenarioOptions } from "./generator-options";
import {
  addBoard,
  addZone,
  canvasGrid,
  cellOwner,
  DEFAULT_TARGET_SCORE,
  duplicateBoard,
  emptyScenario,
  eraseCell,
  isTargetScoreValid,
  narrowestWidth,
  paintCell,
  portTypeCounts,
  pruneStrandedPorts,
  removeBoard,
  removeZone,
  renameZone,
  setBoardPlayers,
  setBoardPortTypeCount,
  setBoardWidth,
  setGeneratorOptions,
  setPortTypeCount,
  setScenarioName,
  setStaticTile,
  setTargetScore,
  setTerrainCount,
  setTokenCount,
  setZoneBalance,
  setZoneHidden,
  setZoneIslands,
  stripFixedSea,
  togglePortSlot,
  tokenCounts,
} from "./scenario-draft";
import {
  BOARD_ROWS,
  boardWidth,
  DEFAULT_WIDTH,
  fixedSeaCells,
  MAX_WIDTH,
  MIN_WIDTH,
  type ScenarioSpec,
} from "./scenario-spec";

/** A scenario with one zone, which a board does not start with. */
function oneZone(): ScenarioSpec {
  return addZone(emptyScenario(), 0);
}

/** A scenario with two spaces painted into its only zone. */
function painted(): ScenarioSpec {
  const start = oneZone();

  return paintCell(paintCell(start, 0, 0, { q: 0, r: 0 }), 0, 0, {
    q: 1,
    r: 0,
  });
}

/** The one zone of the one board of a scenario. */
function zone(spec: ScenarioSpec, index = 0) {
  return spec.boards[0].zones[index];
}

describe("canvasGrid", () => {
  it("swells N, N+1, N+2, N+3 then back down, over seven rows", () => {
    const cells = canvasGrid(5);
    const lengths = Array.from(
      { length: BOARD_ROWS },
      (_, r) => cells.filter(c => c.r === r).length,
    );

    expect(lengths).toEqual([5, 6, 7, 8, 7, 6, 5]);
    expect(cells).toHaveLength(44);
  });

  it("pulls each row left so the outline stays centred", () => {
    const cells = canvasGrid(3);
    const firstOf = (r: number) => cells.find(c => c.r === r)?.q;

    expect(firstOf(0)).toBe(0);
    expect(firstOf(1)).toBe(-1);
    expect(firstOf(3)).toBe(-3);
    expect(firstOf(6)).toBe(-3);
  });
});

describe("narrowestWidth", () => {
  it("is the smallest board on one with nothing painted", () => {
    expect(narrowestWidth(emptyScenario().boards[0])).toBe(MIN_WIDTH);
  });

  it("grows to hold the space painted furthest out", () => {
    const wide = paintCell(oneZone(), 0, 0, { q: 6, r: 2 });

    expect(narrowestWidth(wide.boards[0])).toBe(7);
  });

  it("counts a static tile like any other space", () => {
    const spec = setStaticTile(emptyScenario(), 0, { q: 7, r: 0 }, "mountains");

    expect(narrowestWidth(spec.boards[0])).toBe(8);
  });

  it("ignores a space that fell outside the seven rows", () => {
    const stray = paintCell(oneZone(), 0, 0, { q: 9, r: 9 });

    expect(narrowestWidth(stray.boards[0])).toBe(MIN_WIDTH);
  });

  it("never grows past the widest board the editor draws", () => {
    const huge = paintCell(oneZone(), 0, 0, { q: 99, r: 0 });

    expect(narrowestWidth(huge.boards[0])).toBe(MAX_WIDTH);
  });
});

describe("setBoardWidth", () => {
  it("starts a board at the width the editor opens on", () => {
    expect(boardWidth(emptyScenario().boards[0])).toBe(DEFAULT_WIDTH);
  });

  it("widens and narrows the board", () => {
    const spec = setBoardWidth(emptyScenario(), 0, 8);

    expect(boardWidth(spec.boards[0])).toBe(8);
    expect(boardWidth(setBoardWidth(spec, 0, 4).boards[0])).toBe(4);
  });

  it("stays within the widths the editor draws", () => {
    const spec = emptyScenario();

    expect(boardWidth(setBoardWidth(spec, 0, 99).boards[0])).toBe(MAX_WIDTH);
    expect(boardWidth(setBoardWidth(spec, 0, 0).boards[0])).toBe(MIN_WIDTH);
  });

  it("refuses to narrow past what is already painted", () => {
    const painted = paintCell(oneZone(), 0, 0, { q: 6, r: 2 });

    expect(boardWidth(setBoardWidth(painted, 0, MIN_WIDTH).boards[0])).toBe(7);
  });
});

describe("cellOwner", () => {
  it("names the zone holding a space", () => {
    const spec = addZone(painted(), 0);
    const two = paintCell(spec, 0, 1, { q: 2, r: 0 });

    expect(cellOwner(two.boards[0], { q: 0, r: 0 })).toEqual({
      kind: "zone",
      zone: 0,
    });
    expect(cellOwner(two.boards[0], { q: 2, r: 0 })).toEqual({
      kind: "zone",
      zone: 1,
    });
  });

  it("hands back the static tile sitting on a space", () => {
    const spec = setStaticTile(
      emptyScenario(),
      0,
      { q: 3, r: 1 },
      "mountains",
      9,
    );
    const owner = cellOwner(spec.boards[0], { q: 3, r: 1 });

    expect(owner).toEqual({
      kind: "static",
      tile: { cell: { q: 3, r: 1 }, terrain: "mountains", number: 9 },
    });
  });

  it("holds nothing on a space nobody claimed", () => {
    expect(cellOwner(emptyScenario().boards[0], { q: 0, r: 0 })).toBeNull();
  });

  it("hands back the board's own sea on the two spaces it fixes", () => {
    const board = emptyScenario().boards[0];

    for (const cell of fixedSeaCells(DEFAULT_WIDTH)) {
      expect(cellOwner(board, cell)).toEqual({
        kind: "static",
        tile: { cell, terrain: "sea" },
      });
    }
  });
});

describe("the sea the board fixes", () => {
  it("takes no paint, and no fixed tile either", () => {
    const [, far] = fixedSeaCells(DEFAULT_WIDTH);
    const start = oneZone();

    expect(paintCell(start, 0, 0, far)).toBe(start);
    expect(setStaticTile(start, 0, far, "mountains", 9)).toBe(start);
  });

  it("keeps a column so narrowing never rubs out the middle row", () => {
    // Painted right where a board one column narrower would fix its sea.
    const spec = paintCell(setBoardWidth(oneZone(), 0, 7), 0, 0, {
      q: 5,
      r: 3,
    });

    expect(narrowestWidth(spec.boards[0])).toBe(7);
    expect(boardWidth(setBoardWidth(spec, 0, MIN_WIDTH).boards[0])).toBe(7);
  });

  it("lifts off whatever an older map left on it", () => {
    const [near, far] = fixedSeaCells(DEFAULT_WIDTH);
    // Painted the long way round, since no tool of the editor reaches there.
    const older: ScenarioSpec = {
      ...oneZone(),
      boards: [
        {
          players: [3],
          width: DEFAULT_WIDTH,
          zones: [
            {
              name: "Île",
              cells: [near, { q: 0, r: 0 }],
              terrainCounts: { forest: 2 },
              numberTokens: [4, 5],
            },
          ],
          statics: [{ cell: far, terrain: "mountains", number: 9 }],
        },
      ],
    };
    const stripped = stripFixedSea(older);

    expect(stripped.boards[0].zones[0].cells).toEqual([{ q: 0, r: 0 }]);
    expect(stripped.boards[0].statics).toEqual([]);
  });

  it("leaves a map that never claimed it alone", () => {
    const spec = painted();

    expect(stripFixedSea(spec).boards[0].zones[0].cells).toEqual(
      spec.boards[0].zones[0].cells,
    );
  });
});

describe("the scenario itself", () => {
  it("starts blank, with one board and no zone at all", () => {
    const spec = emptyScenario();

    expect(spec.name).toBe("");
    expect(spec.boards).toHaveLength(1);
    expect(spec.boards[0].players).toEqual([3]);
    // A map made of fixed tiles alone is a scenario too: the author asks for a
    // zone when he wants one drawn.
    expect(spec.boards[0].zones).toEqual([]);
  });

  it("takes a name and a score to reach", () => {
    const spec = setTargetScore(
      setScenarioName(emptyScenario(), "Les quatre îles"),
      13,
    );

    expect(spec.name).toBe("Les quatre îles");
    expect(spec.targetScore).toBe(13);
  });

  it("takes a whole score to reach, from 1 to 30", () => {
    expect([1, DEFAULT_TARGET_SCORE, 30].every(isTargetScoreValid)).toBe(true);
    expect([0, -1, 31, 11.5, Number.NaN].some(isTargetScoreValid)).toBe(false);
  });

  it("carries the generator settings it is drawn under", () => {
    const spec = setGeneratorOptions(
      setGeneratorOptions(emptyScenario(), { avoidReds: false }),
      { tolerancePct: 40 },
    );

    expect(spec.options?.avoidReds).toBe(false);
    expect(spec.options?.tolerancePct).toBe(40);
    // Saved whole, so a default that moves later doesn't move the scenario.
    expect(spec.options).toEqual(
      scenarioOptions({ avoidReds: false, tolerancePct: 40 }),
    );
  });
});

describe("boards", () => {
  it("adds an empty board for another player count", () => {
    const spec = addBoard(painted(), [4]);

    expect(spec.boards).toHaveLength(2);
    expect(spec.boards[1].players).toEqual([4]);
    expect(spec.boards[1].zones).toEqual([]);
  });

  it("copies a board over to another player count, spaces and bags", () => {
    const spec = duplicateBoard(
      setTerrainCount(painted(), 0, 0, "forest", 2),
      0,
      [5, 6],
    );

    expect(spec.boards[1].players).toEqual([5, 6]);
    expect(spec.boards[1].zones[0].cells).toHaveLength(2);
    expect(spec.boards[1].zones[0].terrainCounts).toEqual({ forest: 2 });
  });

  it("copies deeply, so painting the copy leaves the original alone", () => {
    const spec = duplicateBoard(painted(), 0, [4]);
    const changed = paintCell(spec, 1, 0, { q: 5, r: 5 });

    expect(changed.boards[1].zones[0].cells).toHaveLength(3);
    expect(changed.boards[0].zones[0].cells).toHaveLength(2);
  });

  it("changes which player counts a board serves, and drops one", () => {
    const two = setBoardPlayers(addBoard(painted(), [4]), 1, [4, 5]);

    expect(two.boards[1].players).toEqual([4, 5]);
    expect(removeBoard(two, 0).boards).toHaveLength(1);
  });
});

describe("zones", () => {
  it("adds zones, numbered after the ones already there", () => {
    const spec = addZone(addZone(addZone(emptyScenario(), 0), 0), 0);

    expect(spec.boards[0].zones.map(z => z.name)).toEqual([
      "Zone 1",
      "Zone 2",
      "Zone 3",
    ]);
  });

  it("takes the name it is given", () => {
    const spec = renameZone(addZone(oneZone(), 0, "Mer"), 0, 0, "Île");

    expect(spec.boards[0].zones.map(z => z.name)).toEqual(["Île", "Mer"]);
  });

  it("removes a zone", () => {
    const left = removeZone(addZone(oneZone(), 0), 0, 0);

    expect(left.boards[0].zones.map(z => z.name)).toEqual(["Zone 2"]);
  });
});

describe("painting", () => {
  it("paints a space into a zone", () => {
    expect(zone(painted()).cells).toEqual([
      { q: 0, r: 0 },
      { q: 1, r: 0 },
    ]);
  });

  it("takes a space from the zone that held it", () => {
    const spec = paintCell(addZone(painted(), 0), 0, 1, { q: 0, r: 0 });

    expect(zone(spec, 0).cells).toEqual([{ q: 1, r: 0 }]);
    expect(zone(spec, 1).cells).toEqual([{ q: 0, r: 0 }]);
  });

  it("unpins the harbours of a space it takes away", () => {
    const pinned = togglePortSlot(painted(), 0, {
      q: 0,
      r: 0,
      dq: 0,
      dr: -1,
    });
    const erased = eraseCell(pinned, 0, { q: 0, r: 0 });

    expect(zone(erased).ports?.slots).toEqual([]);
    expect(zone(erased).cells).toEqual([{ q: 1, r: 0 }]);
  });

  it("leaves a zone with no harbour bag alone when erasing", () => {
    const erased = eraseCell(painted(), 0, { q: 0, r: 0 });

    expect(zone(erased).ports).toBeUndefined();
  });

  it("paints nothing on a board that has no zone yet", () => {
    // The map can be drawn with fixed tiles alone, and the brush then has
    // nowhere to put anything: the space is left to whoever holds it.
    const blank = emptyScenario();

    expect(paintCell(blank, 0, 0, { q: 0, r: 0 })).toBe(blank);
  });

  it("erases a static tile like any other space", () => {
    const spec = setStaticTile(emptyScenario(), 0, { q: 2, r: 2 }, "sea");
    const erased = eraseCell(spec, 0, { q: 2, r: 2 });

    expect(erased.boards[0].statics).toEqual([]);
  });
});

describe("bags", () => {
  it("declares how many tiles of a terrain a zone holds", () => {
    const spec = setTerrainCount(painted(), 0, 0, "forest", 2);

    expect(zone(spec).terrainCounts).toEqual({ forest: 2 });
  });

  it("clears a terrain brought back down to nothing", () => {
    const spec = setTerrainCount(
      setTerrainCount(painted(), 0, 0, "forest", 2),
      0,
      0,
      "forest",
      0,
    );

    expect(zone(spec).terrainCounts).toEqual({});
  });

  it("counts the tokens and the harbours of a bag", () => {
    expect(tokenCounts([4, 4, 5])).toEqual(
      new Map([
        [4, 2],
        [5, 1],
      ]),
    );
    expect(portTypeCounts(["wood", "wood"])).toEqual(new Map([["wood", 2]]));
  });

  it("keeps the token bag in order, whatever order it was filled in", () => {
    const spec = setTokenCount(
      setTokenCount(setTokenCount(painted(), 0, 0, 10, 1), 0, 0, 4, 2),
      0,
      0,
      6,
      1,
    );

    expect(zone(spec).numberTokens).toEqual([4, 4, 6, 10]);
  });

  it("empties a token out of the bag, and never goes below empty", () => {
    const filled = setTokenCount(painted(), 0, 0, 8, 2);

    expect(zone(setTokenCount(filled, 0, 0, 8, 0)).numberTokens).toEqual([]);
    expect(zone(setTokenCount(filled, 0, 0, 8, -3)).numberTokens).toEqual([]);
  });

  it("fills the harbour bag by type", () => {
    const spec = setPortTypeCount(
      setPortTypeCount(painted(), 0, 0, "generic", 2),
      0,
      0,
      "wood",
      1,
    );

    expect(zone(spec).ports?.types).toEqual(["generic", "generic", "wood"]);
    expect(
      zone(setPortTypeCount(spec, 0, 0, "generic", 0)).ports?.types,
    ).toEqual(["wood"]);
  });
});

describe("zone options", () => {
  it("lays a zone face down and back up", () => {
    const hidden = setZoneHidden(painted(), 0, 0, true);

    expect(zone(hidden).hidden).toBe(true);
    expect(zone(setZoneHidden(hidden, 0, 0, false))).not.toHaveProperty(
      "hidden",
    );
  });

  it("asks a zone's land to form islands, then stops asking", () => {
    const grown = setZoneIslands(painted(), 0, 0, [2, 3]);

    expect(zone(grown).islands).toEqual([2, 3]);
    expect(zone(setZoneIslands(grown, 0, 0, null))).not.toHaveProperty(
      "islands",
    );
  });

  it("holds a zone to a margin of its own, then stops holding it", () => {
    const held = setZoneBalance(painted(), 0, 0, 15);

    expect(zone(held).balanceTolerance).toBe(15);
    expect(zone(setZoneBalance(held, 0, 0, null))).not.toHaveProperty(
      "balanceTolerance",
    );
  });
});

describe("harbours", () => {
  const slot = { q: 0, r: 0, dq: 0, dr: -1 } as const;

  /** A scenario whose (0,0) is a fixed land tile rather than a zone's space. */
  function onStatic(): ScenarioSpec {
    return setStaticTile(painted(), 0, { q: 0, r: 0 }, "hills", 6);
  }

  it("pins a harbour on an edge, and unpins the same one", () => {
    const pinned = togglePortSlot(painted(), 0, slot);

    expect(zone(pinned).ports?.slots).toEqual([slot]);
    expect(zone(togglePortSlot(pinned, 0, slot)).ports?.slots).toEqual([]);
  });

  it("tells one edge of a space from another", () => {
    const next = { q: 1, r: 0, dq: 0, dr: -1 } as const;
    const both = togglePortSlot(togglePortSlot(painted(), 0, slot), 0, next);

    expect(zone(both).ports?.slots).toEqual([slot, next]);
  });

  it("pins a second harbour on a space, on an edge leaving a corner free", () => {
    const across = { q: 0, r: 0, dq: 0, dr: 1 } as const;
    const both = togglePortSlot(togglePortSlot(painted(), 0, slot), 0, across);

    expect(zone(both).ports?.slots).toEqual([slot, across]);
  });

  it("refuses one on the edge beside it, which it meets at a corner", () => {
    const beside = { q: 0, r: 0, dq: 1, dr: -1 } as const;
    const crowded = togglePortSlot(
      togglePortSlot(painted(), 0, slot),
      0,
      beside,
    );

    expect(zone(crowded).ports?.slots).toEqual([slot]);
  });

  it("refuses a harbour meeting one already pinned at a corner", () => {
    // Both edges run onto (1,-1) and end at the corner (0,0) and (1,0) share:
    // two harbours always leave a free corner between them.
    const first = { q: 0, r: 0, dq: 1, dr: -1 } as const;
    const touching = { q: 1, r: 0, dq: 0, dr: -1 } as const;
    const pinned = togglePortSlot(painted(), 0, first);

    expect(zone(togglePortSlot(pinned, 0, touching)).ports?.slots).toEqual([
      first,
    ]);
  });

  it("refuses a harbour on a space the map never painted", () => {
    const nowhere = { q: 5, r: 5, dq: 0, dr: -1 } as const;

    expect(togglePortSlot(painted(), 0, nowhere)).toEqual(painted());
  });

  it("refuses a harbour on a space the draw could turn into sea", () => {
    // One sea tile for two spaces: which of them comes up as water is decided
    // on the night, so neither is a coast to print a harbour on.
    const drawn = setTerrainCount(painted(), 0, 0, "sea", 1);

    expect(togglePortSlot(drawn, 0, slot)).toEqual(drawn);
  });

  it("refuses a harbour on a zone laid face down", () => {
    // Its bag is all land, so the space is certain — but a tile nobody has
    // turned over yet shows no coast to print a harbour on.
    const fog = setZoneHidden(painted(), 0, 0, true);

    expect(togglePortSlot(fog, 0, slot)).toEqual(fog);
  });

  it("refuses an edge facing another tile rather than the sea", () => {
    // (1,0) is the zone's other space, land in every draw: the edge between the
    // two is no coast, and a harbour trades across water or not at all.
    const inland = { q: 0, r: 0, dq: 1, dr: 0 } as const;

    expect(togglePortSlot(painted(), 0, inland)).toEqual(painted());
  });

  it("refuses a harbour on a fixed sea tile", () => {
    const sea = setStaticTile(painted(), 0, { q: 0, r: 0 }, "sea");

    expect(togglePortSlot(sea, 0, slot)).toEqual(sea);
  });

  it("leaves the harbours already in the bag where they are", () => {
    const spec = setPortTypeCount(painted(), 0, 0, "wood", 1);

    expect(zone(togglePortSlot(spec, 0, slot)).ports?.types).toEqual(["wood"]);
  });

  it("fills the bag of the zone holding the space, not the one being edited", () => {
    // The author has zone 1 open, but (0,0) was painted into zone 2 — which is
    // the zone whose coast the harbour sits on.
    const spec = paintCell(addZone(painted(), 0), 0, 1, { q: 0, r: 0 });
    const pinned = togglePortSlot(spec, 0, slot);

    expect(zone(pinned, 0).ports).toBeUndefined();
    expect(zone(pinned, 1).ports?.slots).toEqual([slot]);
  });

  it("fills the board's own bag for a harbour on a static tile", () => {
    const pinned = togglePortSlot(onStatic(), 0, slot);

    expect(pinned.boards[0].ports).toEqual({ types: [], slots: [slot] });
    expect(zone(pinned).ports).toBeUndefined();
  });

  it("unpins a harbour of the board's own bag", () => {
    const pinned = togglePortSlot(onStatic(), 0, slot);

    expect(togglePortSlot(pinned, 0, slot).boards[0].ports?.slots).toEqual([]);
  });

  it("unpins a board harbour along with the tile it hugged", () => {
    const erased = eraseCell(togglePortSlot(onStatic(), 0, slot), 0, {
      q: 0,
      r: 0,
    });

    expect(erased.boards[0].ports?.slots).toEqual([]);
  });

  it("unpins a harbour whose water was painted over", () => {
    // (0,-1) was the open sea the harbour traded across; painting it into the
    // zone leaves the harbour hugging land on both sides.
    const pinned = togglePortSlot(painted(), 0, slot);
    const filled = paintCell(pinned, 0, 0, { q: 0, r: -1 });

    expect(zone(filled).ports?.slots).toEqual([]);
  });

  it("unpins a harbour whose space stopped being certain land", () => {
    const pinned = togglePortSlot(painted(), 0, slot);

    expect(zone(setTerrainCount(pinned, 0, 0, "sea", 1)).ports?.slots).toEqual(
      [],
    );
    expect(zone(setZoneHidden(pinned, 0, 0, true)).ports?.slots).toEqual([]);
  });

  it("takes the stranded harbours off a scenario read back from storage", () => {
    // A map painted over before harbours were lifted off comes back with them
    // inland, where nothing in the editor could reach them.
    const pinned = togglePortSlot(painted(), 0, slot);
    const broken: ScenarioSpec = {
      ...pinned,
      boards: [
        {
          ...pinned.boards[0],
          statics: [{ cell: { q: 0, r: -1 }, terrain: "hills" }],
        },
      ],
    };

    expect(zone(pruneStrandedPorts(broken)).ports?.slots).toEqual([]);
  });

  it("fills the board's own bag by type", () => {
    const spec = setBoardPortTypeCount(
      setBoardPortTypeCount(painted(), 0, "generic", 2),
      0,
      "wood",
      1,
    );

    expect(spec.boards[0].ports?.types).toEqual(["generic", "generic", "wood"]);
    expect(
      setBoardPortTypeCount(spec, 0, "generic", 0).boards[0].ports?.types,
    ).toEqual(["wood"]);
  });
});

describe("static tiles", () => {
  it("fixes a terrain, with or without a token", () => {
    const spec = setStaticTile(
      setStaticTile(emptyScenario(), 0, { q: 0, r: 1 }, "sea"),
      0,
      { q: 1, r: 1 },
      "mountains",
      9,
    );

    expect(spec.boards[0].statics).toEqual([
      { cell: { q: 0, r: 1 }, terrain: "sea" },
      { cell: { q: 1, r: 1 }, terrain: "mountains", number: 9 },
    ]);
  });

  it("takes the space out of the zone that held it", () => {
    const spec = setStaticTile(painted(), 0, { q: 0, r: 0 }, "desert");

    expect(zone(spec).cells).toEqual([{ q: 1, r: 0 }]);
    expect(spec.boards[0].statics).toHaveLength(1);
  });

  it("replaces the static tile already on the space", () => {
    const spec = setStaticTile(
      setStaticTile(emptyScenario(), 0, { q: 0, r: 1 }, "sea"),
      0,
      { q: 0, r: 1 },
      "desert",
    );

    expect(spec.boards[0].statics).toEqual([
      { cell: { q: 0, r: 1 }, terrain: "desert" },
    ]);
  });
});
