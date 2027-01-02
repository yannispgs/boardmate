/**
 * What counting the points keeps on the phone (see `form-draft`): the names of
 * its forms, and their state laid flat, one field per value typed — so that
 * only what was actually typed is taken back.
 */

import type { GameId, PlayerId } from "@/lib/domain";

import type { DraftFields } from "./form-draft";

/** One form of a count: the sheet, or one manche being closed or put right. */
export type CountForm =
  | "sheet"
  | "piles"
  | "totals"
  | "winner"
  | "camps"
  | `stage.${number}.${"close" | "fix"}`;

/** Every form of one party's count, forgotten together once it has ended. */
export function countDraftPrefix(gameId: GameId): string {
  return `count.${gameId}.`;
}

export function countDraftForm(gameId: GameId, form: CountForm): string {
  return `${countDraftPrefix(gameId)}${form}`;
}

/** Both forms of one manche; the last dot keeps manche 1 apart from 10. */
export function stageDraftPrefix(gameId: GameId, stage: number): string {
  return `${countDraftPrefix(gameId)}stage.${stage}.`;
}

/** The fields of a flat value whose entries all hold the same kind of thing. */
export function draftFields<T>(
  entries: ReadonlyArray<readonly [name: string, label: string]>,
  schema: DraftFields<Record<string, T>>[string]["schema"],
): DraftFields<Record<string, T>> {
  return Object.fromEntries(
    entries.map(([name, label]) => [name, { label, schema }]),
  );
}

type Seats = ReadonlyArray<{ id: PlayerId; name: string }>;

/** One field per player: `points.<id>`, said as `label` says it. */
export function playerFields<T>(
  part: string,
  players: Seats,
  label: (name: string) => string,
  schema: DraftFields<Record<string, T>>[string]["schema"],
): DraftFields<Record<string, T>> {
  return draftFields(
    players.map(p => [`${part}.${p.id}`, label(p.name)] as const),
    schema,
  );
}

/** A map by player as those fields hold it, players with nothing left out. */
export function playerValues<T>(
  part: string,
  players: Seats,
  map: Readonly<Record<string, T | undefined>>,
): Record<string, T> {
  const values: Record<string, T> = {};

  for (const { id } of players) {
    const value = map[id];

    if (value !== undefined) {
      values[`${part}.${id}`] = value;
    }
  }

  return values;
}

/** The map by player read back from those fields. */
export function playerMap<T>(
  part: string,
  players: Seats,
  values: Readonly<Record<string, unknown>>,
): Record<string, T> {
  const map: Record<string, T> = {};

  for (const { id } of players) {
    const value = values[`${part}.${id}`];

    if (value !== undefined) {
      map[id] = value as T;
    }
  }

  return map;
}

/** One typeable cell of a category sheet. */
export interface GridCell {
  /** The field's name. */
  name: string;
  label: string;
  playerId: PlayerId;
  key: string;
}

type CellRaw = Record<string, Record<string, string>>;

/**
 * The cells of a sheet the table types in. The read-only lines are not among
 * them: they follow the game, and are never kept nor put back.
 */
export function gridCells(
  players: Seats,
  categories: ReadonlyArray<{ key: string; label: string }>,
  readOnlyKeys: readonly string[] = [],
): GridCell[] {
  const typeable = categories.filter(c => !readOnlyKeys.includes(c.key));

  return players.flatMap(player =>
    typeable.map(category => ({
      name: `${player.id}.${category.key}`,
      label: `${player.name} — ${category.label}`,
      playerId: player.id,
      key: category.key,
    })),
  );
}

/** What the sheet holds, cell by cell; an empty one reads as `""`. */
export function cellValues(
  raw: CellRaw,
  cells: readonly GridCell[],
): Record<string, string> {
  return Object.fromEntries(
    cells.map(c => [c.name, raw[c.playerId]?.[c.key] ?? ""]),
  );
}

/** The sheet with those cells put back, the others left as they are. */
export function withCells(
  raw: CellRaw,
  cells: readonly GridCell[],
  values: Readonly<Record<string, string>>,
): CellRaw {
  const next: CellRaw = { ...raw };

  for (const { name, playerId, key } of cells) {
    next[playerId] = { ...next[playerId], [key]: values[name] ?? "" };
  }

  return next;
}

/** A pile of the ring, and the field that keeps it. */
export interface PileField {
  name: string;
  label: string;
  /** Where the ring holds it: a seat's position, not its players. */
  key: string;
}

const byId = (one: PlayerId, other: PlayerId) => (one < other ? -1 : 1);

/**
 * The piles as their drafts name them: by the two players who share each one,
 * so that a table reseated between two visits takes back the piles still
 * standing between the same neighbours, and no other. At two, both piles are
 * the same pair: only their direction tells them apart.
 */
export function pileFields(
  piles: ReadonlyArray<{ key: string; between: readonly [PlayerId, PlayerId] }>,
  players: Seats,
): PileField[] {
  const names = new Map(players.map(p => [p.id, p.name]));

  return piles.map(({ key, between }) => ({
    name: (piles.length > 2 ? between.toSorted(byId) : between).join("+"),
    label: `Tas entre ${names.get(between[0])} et ${names.get(between[1])}`,
    key,
  }));
}

export function pileValues(
  piles: Readonly<Record<string, number>>,
  fields: readonly PileField[],
): Record<string, number> {
  return Object.fromEntries(
    fields.flatMap(f =>
      piles[f.key] === undefined ? [] : [[f.name, piles[f.key]]],
    ),
  );
}

export function pilesFromValues(
  values: Readonly<Record<string, number>>,
  fields: readonly PileField[],
): Record<string, number> {
  return Object.fromEntries(
    fields.flatMap(f =>
      values[f.name] === undefined ? [] : [[f.key, values[f.name]]],
    ),
  );
}
