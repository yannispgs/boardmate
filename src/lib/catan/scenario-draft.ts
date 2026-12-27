/**
 * Editing an authored scenario, as pure functions.
 *
 * Every operation the scenario editor offers lives here and takes a whole
 * {@link ScenarioSpec} to a new one, so the screen itself holds nothing but the
 * current spec and what the author has selected. Nothing here judges whether the
 * result adds up — that stays {@link validateScenarioSpec}'s job, run on every
 * keystroke, so the author can leave the scenario half-painted while they work.
 *
 * The one invariant kept throughout: **a space belongs to at most one thing**.
 * Painting a space into a zone takes it away from whatever held it before,
 * which is what makes painting feel like painting. The two spaces a board fixes
 * to the open sea belong to the board itself: no tool here touches them, and
 * {@link stripFixedSea} lifts off whatever an older scenario left on them.
 */

import type { CatanPortType } from "./board";
import { type GeneratorOptions, scenarioOptions } from "./generator-options";
import {
  boardOutline,
  boardWidth,
  cellKey,
  DEFAULT_WIDTH,
  fixedSeaCells,
  isFixedSea,
  MAX_WIDTH,
  MIN_WIDTH,
  minimumWidth,
  pinnedSlots,
  portEdges,
  type ScenarioBoardSpec,
  type ScenarioSpec,
  type ScenarioZone,
  type SpecCell,
  type SpecPort,
  type SpecPortBag,
  type SpecTerrain,
  type StaticTile,
  strandedPorts,
} from "./scenario-spec";

/** The tokens a bag may hold, in the order the editor lists them. */
export const TOKEN_VALUES = [2, 3, 4, 5, 6, 8, 9, 10, 11, 12];

/** The spaces of a board `width` wide — the canvas is exactly the map. */
export function canvasGrid(width: number): SpecCell[] {
  return boardOutline(width);
}

/**
 * The narrowest the author may take this board without pushing painted spaces
 * off the map. Narrowing to that and no further is what keeps a stray click
 * from silently deleting an island.
 */
export function narrowestWidth(board: ScenarioBoardSpec): number {
  return minimumWidth(boardCells(board));
}

/** Sets a board's width, refusing to cut off anything already painted. */
export function setBoardWidth(
  spec: ScenarioSpec,
  index: number,
  width: number,
): ScenarioSpec {
  const clamped = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, width));

  return withBoard(spec, index, board => ({
    ...board,
    width: Math.max(clamped, narrowestWidth(board)),
  }));
}

/** Every space a board has claimed, zones and static tiles alike. */
function boardCells(board: ScenarioBoardSpec): SpecCell[] {
  return [
    ...board.zones.flatMap(zone => zone.cells),
    ...(board.statics ?? []).map(tile => tile.cell),
  ];
}

/** What holds a space, if anything — what the canvas colours it by. */
export type CellOwner =
  { kind: "zone"; zone: number } | { kind: "static"; tile: StaticTile } | null;

/** What holds a given space of a board. */
export function cellOwner(board: ScenarioBoardSpec, cell: SpecCell): CellOwner {
  // The board's own sea comes first: those two spaces hold a sea tile in every
  // game, whoever painted over them before they were the board's to keep.
  if (isFixedSea(boardWidth(board), cell)) {
    return {
      kind: "static",
      tile: { cell: { q: cell.q, r: cell.r }, terrain: "sea" },
    };
  }

  const key = cellKey(cell);
  const zone = board.zones.findIndex(z =>
    z.cells.some(c => cellKey(c) === key),
  );

  if (zone !== -1) {
    return { kind: "zone", zone };
  }

  const tile = (board.statics ?? []).find(t => cellKey(t.cell) === key);

  return tile ? { kind: "static", tile } : null;
}

/** A zone with nothing in it yet. */
export function emptyZone(name: string): ScenarioZone {
  return { name, cells: [], terrainCounts: {}, numberTokens: [] };
}

/**
 * A bare board, used at the given player counts. It starts with **no zone at
 * all**: a scenario whose map is drawn tile by tile has nothing to draw at
 * random, and an empty zone nobody asked for would only be one more thing to
 * delete before saving.
 */
export function emptyBoard(players: number[]): ScenarioBoardSpec {
  return { players, width: DEFAULT_WIDTH, zones: [] };
}

/**
 * The score a scenario is played to until its author says otherwise — the one
 * the shortest Marins scenarios use.
 */
export const DEFAULT_TARGET_SCORE = 12;

/** The scores a scenario may be played to — the database holds to them too. */
export const TARGET_SCORE_RANGE = { min: 1, max: 30 } as const;

/** Whether a score to reach can be saved: an emptied field reads as 0. */
export function isTargetScoreValid(score: number): boolean {
  return (
    Number.isInteger(score) &&
    score >= TARGET_SCORE_RANGE.min &&
    score <= TARGET_SCORE_RANGE.max
  );
}

/** A blank scenario: one board for three players, nothing painted. */
export function emptyScenario(): ScenarioSpec {
  return {
    name: "",
    targetScore: DEFAULT_TARGET_SCORE,
    boards: [emptyBoard([3])],
  };
}

/**
 * Replaces one board of a scenario with what `change` makes of it, then lifts
 * off the harbours that change stranded.
 *
 * Every edit of a board goes through here, so no tool has to remember that
 * painting a space can leave a harbour three spaces away hugging nothing: a
 * harbour is only a harbour while it has a coast, and one that has lost it is
 * taken off the map instead of being drawn in the middle of an island.
 */
function withBoard(
  spec: ScenarioSpec,
  index: number,
  change: (board: ScenarioBoardSpec) => ScenarioBoardSpec,
): ScenarioSpec {
  return {
    ...spec,
    boards: spec.boards.map((board, i) =>
      i === index ? prunePorts(change(board)) : board,
    ),
  };
}

/** The same board with every harbour it no longer has a coast for unpinned. */
function prunePorts(board: ScenarioBoardSpec): ScenarioBoardSpec {
  return strandedPorts(board).reduce(
    (pruned, port) => withoutSlot(pruned, port),
    board,
  );
}

/**
 * The same scenario with its stranded harbours unpinned, board by board. Run
 * when a scenario is opened: a map authored before this rule — or painted over
 * in a version that let a harbour stay behind — comes back with harbours inland,
 * which nothing in the editor could then take off but the space they sit on.
 */
export function pruneStrandedPorts(spec: ScenarioSpec): ScenarioSpec {
  return { ...spec, boards: spec.boards.map(prunePorts) };
}

/** Replaces one zone of one board with what `change` makes of it. */
function withZone(
  spec: ScenarioSpec,
  board: number,
  zone: number,
  change: (zone: ScenarioZone) => ScenarioZone,
): ScenarioSpec {
  return withBoard(spec, board, b => ({
    ...b,
    zones: b.zones.map((z, i) => (i === zone ? change(z) : z)),
  }));
}

export function setScenarioName(
  spec: ScenarioSpec,
  name: string,
): ScenarioSpec {
  return { ...spec, name };
}

export function setTargetScore(
  spec: ScenarioSpec,
  targetScore: number,
): ScenarioSpec {
  return { ...spec, targetScore };
}

/**
 * Changes some of the generator settings the scenario is drawn under, leaving
 * the rest as they were. Saved whole rather than as the difference from the
 * defaults: what an author sees in the panel is what the scenario keeps, even
 * if a default moves under it in a later version.
 */
export function setGeneratorOptions(
  spec: ScenarioSpec,
  patch: Partial<GeneratorOptions>,
): ScenarioSpec {
  return { ...spec, options: { ...scenarioOptions(spec.options), ...patch } };
}

/** Adds an empty board for another player count. */
export function addBoard(spec: ScenarioSpec, players: number[]): ScenarioSpec {
  return { ...spec, boards: [...spec.boards, emptyBoard(players)] };
}

/**
 * Copies a board over to another player count — the rulebook's maps differ by a
 * few tiles between counts, so the author starts from the one next door rather
 * than painting the whole thing again.
 */
export function duplicateBoard(
  spec: ScenarioSpec,
  index: number,
  players: number[],
): ScenarioSpec {
  const copy = structuredClone(spec.boards[index]);

  return { ...spec, boards: [...spec.boards, { ...copy, players }] };
}

export function removeBoard(spec: ScenarioSpec, index: number): ScenarioSpec {
  return { ...spec, boards: spec.boards.filter((_, i) => i !== index) };
}

export function setBoardPlayers(
  spec: ScenarioSpec,
  index: number,
  players: number[],
): ScenarioSpec {
  return withBoard(spec, index, board => ({ ...board, players }));
}

export function addZone(
  spec: ScenarioSpec,
  board: number,
  name?: string,
): ScenarioSpec {
  return withBoard(spec, board, b => ({
    ...b,
    zones: [...b.zones, emptyZone(name ?? `Zone ${b.zones.length + 1}`)],
  }));
}

export function removeZone(
  spec: ScenarioSpec,
  board: number,
  zone: number,
): ScenarioSpec {
  return withBoard(spec, board, b => ({
    ...b,
    zones: b.zones.filter((_, i) => i !== zone),
  }));
}

export function renameZone(
  spec: ScenarioSpec,
  board: number,
  zone: number,
  name: string,
): ScenarioSpec {
  return withZone(spec, board, zone, z => ({ ...z, name }));
}

/**
 * Takes a space away from whatever holds it — a zone, or a static tile. The
 * harbours pinned on it go too: a space nothing holds is open sea, and open sea
 * has no coast to pin a harbour on.
 */
export function eraseCell(
  spec: ScenarioSpec,
  board: number,
  cell: SpecCell,
): ScenarioSpec {
  const key = cellKey(cell);
  const unpin = (bag: SpecPortBag | undefined): SpecPortBag | undefined =>
    bag && { ...bag, slots: bag.slots?.filter(slot => cellKey(slot) !== key) };

  return withBoard(spec, board, b => ({
    ...b,
    zones: b.zones.map(zone => ({
      ...zone,
      cells: zone.cells.filter(c => cellKey(c) !== key),
      ports: unpin(zone.ports),
    })),
    statics: (b.statics ?? []).filter(tile => cellKey(tile.cell) !== key),
    ports: unpin(b.ports),
  }));
}

/**
 * The same scenario with its fixed sea spaces taken back from whatever claimed
 * them, harbours pinned on them included. Run when a scenario is opened: a map
 * authored before those spaces became the board's own may still paint over them,
 * and the author has no way of lifting them off by hand. Whatever a zone's bag
 * then over-declares comes up as a tile count to put right.
 */
export function stripFixedSea(spec: ScenarioSpec): ScenarioSpec {
  return spec.boards.reduce(
    (stripped, board, index) =>
      fixedSeaCells(boardWidth(board)).reduce(
        (current, cell) => eraseCell(current, index, cell),
        stripped,
      ),
    spec,
  );
}

/** Paints a space into a zone, taking it from whatever held it before. */
export function paintCell(
  spec: ScenarioSpec,
  board: number,
  zone: number,
  cell: SpecCell,
): ScenarioSpec {
  const target = spec.boards[board];

  // Nothing to paint into on a map that has no zone yet, and nothing to paint on
  // a space the board fixes to the open sea: either way the space keeps whatever
  // holds it rather than being rubbed out on the way to nowhere.
  if (
    target.zones[zone] === undefined ||
    isFixedSea(boardWidth(target), cell)
  ) {
    return spec;
  }

  const cleared = eraseCell(spec, board, cell);

  return withZone(cleared, board, zone, z => ({
    ...z,
    cells: [...z.cells, { q: cell.q, r: cell.r }],
  }));
}

/** How many tiles of each terrain a bag holds — one entry per terrain shown. */
export function setTerrainCount(
  spec: ScenarioSpec,
  board: number,
  zone: number,
  terrain: SpecTerrain,
  count: number,
): ScenarioSpec {
  return withZone(spec, board, zone, z => {
    const terrainCounts = { ...z.terrainCounts };

    if (count > 0) {
      terrainCounts[terrain] = count;
    } else {
      delete terrainCounts[terrain];
    }

    return { ...z, terrainCounts };
  });
}

/** How many of a given multiset entry there are, by value. */
function counts<T extends string | number>(values: T[]): Map<T, number> {
  const map = new Map<T, number>();

  for (const value of values) {
    map.set(value, (map.get(value) ?? 0) + 1);
  }

  return map;
}

/** How many of each token a bag holds — what the editor's counters show. */
export function tokenCounts(tokens: number[]): Map<number, number> {
  return counts(tokens);
}

/** How many harbours of each type a bag holds. */
export function portTypeCounts(
  types: CatanPortType[],
): Map<CatanPortType, number> {
  return counts(types);
}

/** Sets how many of one token a bag holds, keeping the bag in order. */
export function setTokenCount(
  spec: ScenarioSpec,
  board: number,
  zone: number,
  token: number,
  count: number,
): ScenarioSpec {
  return withZone(spec, board, zone, z => {
    const kept = tokenCounts(z.numberTokens);

    kept.set(token, Math.max(0, count));

    const numberTokens = TOKEN_VALUES.flatMap(value =>
      Array.from({ length: kept.get(value) ?? 0 }, () => value),
    );

    return { ...z, numberTokens };
  });
}

/** The same bag, holding `count` harbours of one type — the rest untouched. */
function withTypeCount(
  bag: SpecPortBag | undefined,
  type: CatanPortType,
  count: number,
): SpecPortBag {
  const kept = portTypeCounts(bag?.types ?? []);

  kept.set(type, Math.max(0, count));

  const types = [...kept.entries()].flatMap(([value, n]) =>
    Array.from({ length: n }, () => value),
  );

  return { ...bag, types };
}

/** Sets how many harbours of one type a zone's bag holds. */
export function setPortTypeCount(
  spec: ScenarioSpec,
  board: number,
  zone: number,
  type: CatanPortType,
  count: number,
): ScenarioSpec {
  return withZone(spec, board, zone, z => ({
    ...z,
    ports: withTypeCount(z.ports, type, count),
  }));
}

/**
 * Sets how many harbours of one type the board's own bag holds — the ones tied
 * to no zone, sitting on a coast the scenario fixes.
 */
export function setBoardPortTypeCount(
  spec: ScenarioSpec,
  board: number,
  type: CatanPortType,
  count: number,
): ScenarioSpec {
  return withBoard(spec, board, b => ({
    ...b,
    ports: withTypeCount(b.ports, type, count),
  }));
}

/** Lays a zone's tiles face down, or back up (the fog island). */
export function setZoneHidden(
  spec: ScenarioSpec,
  board: number,
  zone: number,
  hidden: boolean,
): ScenarioSpec {
  return withZone(spec, board, zone, z => {
    const { hidden: _was, ...rest } = z;

    return hidden ? { ...rest, hidden: true } : rest;
  });
}

/**
 * How many islands a zone's land should form, or `null` to let the land fall
 * where the shuffle drops it.
 */
export function setZoneIslands(
  spec: ScenarioSpec,
  board: number,
  zone: number,
  islands: readonly [number, number] | null,
): ScenarioSpec {
  return withZone(spec, board, zone, z => {
    const { islands: _were, ...rest } = z;

    return islands === null ? rest : { ...rest, islands };
  });
}

/**
 * The margin a zone's own resource balance is held to, in percent, or `null`
 * for a zone that only serves the board's overall balance. It stays on the zone
 * whatever the scenario's master switch says, so turning zone balance off and
 * back on hands every margin back untouched.
 */
export function setZoneBalance(
  spec: ScenarioSpec,
  board: number,
  zone: number,
  tolerance: number | null,
): ScenarioSpec {
  return withZone(spec, board, zone, z => {
    const { balanceTolerance: _was, ...rest } = z;

    return tolerance === null ? rest : { ...rest, balanceTolerance: tolerance };
  });
}

/** Whether two harbours sit on the same edge of the same space. */
function samePort(a: SpecPort, b: SpecPort): boolean {
  return a.q === b.q && a.r === b.r && a.dq === b.dq && a.dr === b.dr;
}

/** Whether a board pins a harbour on that edge, in any of its bags. */
function pinsPort(board: ScenarioBoardSpec, port: SpecPort): boolean {
  return pinnedSlots(board).some(slot => samePort(slot, port));
}

/** The same bag, with one more harbour pinned on it. */
function withSlot(bag: SpecPortBag | undefined, port: SpecPort): SpecPortBag {
  return { types: bag?.types ?? [], slots: [...(bag?.slots ?? []), port] };
}

/** The same board, with that harbour unpinned from wherever it was. */
function withoutSlot(
  board: ScenarioBoardSpec,
  port: SpecPort,
): ScenarioBoardSpec {
  const unpin = (bag: SpecPortBag | undefined): SpecPortBag | undefined =>
    bag && { ...bag, slots: (bag.slots ?? []).filter(s => !samePort(s, port)) };

  return {
    ...board,
    zones: board.zones.map(zone => ({ ...zone, ports: unpin(zone.ports) })),
    ports: unpin(board.ports),
  };
}

/**
 * Pins a harbour on an edge, or unpins the one already there.
 *
 * Which bag it lands in follows the space it hugs rather than the zone being
 * edited: a space of a zone fills that zone's bag, a static tile — where a
 * printed map puts the harbours along its fixed coasts — fills the board's own.
 * Unpinning reaches into whichever bag holds it, so a harbour is never stranded
 * in one the author is no longer looking at.
 *
 * An edge that is no coast in every draw is refused outright rather than
 * reported afterwards, and so is one running into a harbour already pinned
 * ({@link portEdges}) — including on the space's own neighbouring edge, since a
 * tile may carry two harbours but never two that meet at a corner.
 */
export function togglePortSlot(
  spec: ScenarioSpec,
  board: number,
  port: SpecPort,
): ScenarioSpec {
  return withBoard(spec, board, b => {
    const stripped = withoutSlot(b, port);

    if (pinsPort(b, port)) {
      return stripped;
    }

    const owner = cellOwner(b, port);

    if (
      owner === null ||
      !portEdges(b, port).some(edge => samePort(edge, port))
    ) {
      return b;
    }

    if (owner.kind === "zone") {
      return {
        ...stripped,
        zones: stripped.zones.map((zone, i) =>
          i === owner.zone
            ? { ...zone, ports: withSlot(zone.ports, port) }
            : zone,
        ),
      };
    }

    return { ...stripped, ports: withSlot(stripped.ports, port) };
  });
}

/**
 * Fixes a space's terrain — and sometimes its token — for every game. The space
 * leaves whatever zone held it, since a static tile is drawn from nothing.
 */
export function setStaticTile(
  spec: ScenarioSpec,
  board: number,
  cell: SpecCell,
  terrain: SpecTerrain,
  number?: number,
): ScenarioSpec {
  // The board's own sea is nobody's tile to fix, not even to the sea itself.
  if (isFixedSea(boardWidth(spec.boards[board]), cell)) {
    return spec;
  }

  const cleared = eraseCell(spec, board, cell);
  const tile: StaticTile =
    number === undefined
      ? { cell: { q: cell.q, r: cell.r }, terrain }
      : { cell: { q: cell.q, r: cell.r }, terrain, number };

  return withBoard(cleared, board, b => ({
    ...b,
    /* c8 ignore next -- `eraseCell` just left `statics` an array; the fallback
       only satisfies the optional type */
    statics: [...(b.statics ?? []), tile],
  }));
}
