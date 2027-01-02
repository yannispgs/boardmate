import { describe, expect, it } from "vitest";

import type { GameListItem, PlayerId } from "@/lib/domain";

import {
  type HomeBoardgame,
  ongoingSummaries,
  recentSummaries,
} from "./home-summary";

function game(
  id: string,
  fields: Partial<GameListItem> & { winners?: string[] },
): GameListItem {
  const names = ["Yannou", "Candice"];

  return {
    id,
    boardgameId: fields.boardgameId ?? "catan",
    round: 1,
    stage: 1,
    status: "ongoing",
    startedAt: "2026-10-01T20:00:00Z",
    endedAt: null,
    ...fields,
    players: names.map(name => ({
      id: name as PlayerId,
      name,
      isWinner: fields.winners?.includes(name) ?? false,
      score: null,
    })),
  } as GameListItem;
}

const BOARDGAMES: Record<string, HomeBoardgame> = {
  catan: { name: "Catan", stages: null },
  odin: { name: "Odin", stages: { label: "Manche", advance: "manual" } },
  cerbere: {
    name: "Cerbère",
    stages: null,
    endCamps: { camps: [], fates: [] },
  },
};
const boardgameOf = (g: GameListItem) =>
  BOARDGAMES[g.boardgameId as unknown as string];

describe("ongoingSummaries", () => {
  it("names each running game with its progress, newest first", () => {
    const summaries = ongoingSummaries(
      [
        game("a", { round: 7, startedAt: "2026-10-01T20:00:00Z" }),
        game("b", {
          boardgameId: "odin" as GameListItem["boardgameId"],
          stage: 3,
          startedAt: "2026-10-01T21:00:00Z",
        }),
      ],
      boardgameOf,
    );

    expect(summaries).toEqual([
      {
        id: "b",
        title: "Odin · Manche 3",
        players: "Yannou, Candice",
        stopped: false,
      },
      {
        id: "a",
        title: "Catan · Tour 7",
        players: "Yannou, Candice",
        stopped: false,
      },
    ]);
  });

  it("says a stopped game waits for its points, not its next turn", () => {
    const [summary] = ongoingSummaries(
      [game("a", { round: 7, status: "scoring" })],
      boardgameOf,
    );

    expect(summary.title).toBe("Catan · Scores à saisir");
    expect(summary.stopped).toBe(true);
  });

  it("still names a game whose boardgame is not loaded yet", () => {
    expect(ongoingSummaries([game("a", {})], () => undefined)[0].title).toBe(
      "Partie · Tour 1",
    );
  });
});

describe("recentSummaries", () => {
  const day = (iso: string) => iso.slice(0, 10);

  it("keeps the last ones ended, with their winners and day", () => {
    const summaries = recentSummaries(
      [
        game("old", { endedAt: "2026-10-02T23:00:00Z", winners: ["Yannou"] }),
        game("new", {
          endedAt: "2026-10-09T23:00:00Z",
          winners: ["Yannou", "Candice"],
        }),
        game("mid", { endedAt: "2026-10-05T23:00:00Z" }),
      ],
      boardgameOf,
      2,
      day,
    );

    expect(summaries).toEqual([
      { id: "new", name: "Catan", detail: "Yannou et Candice · 2026-10-09" },
      { id: "mid", name: "Catan", detail: "2026-10-05" },
    ]);
  });

  it("says the whole table lost when a camp won with nobody in it", () => {
    const party = game("c", {
      boardgameId: "cerbere" as GameListItem["boardgameId"],
      endedAt: "2027-01-02T23:00:00Z",
    });

    expect(recentSummaries([party], boardgameOf, 1, day)).toEqual([
      {
        id: "c",
        name: "Cerbère",
        detail: "Toute la table perd · 2027-01-02",
      },
    ]);
  });

  it("names the winners of a team game as their team", () => {
    const player = (name: string, team: number, isWinner: boolean) => ({
      id: name as PlayerId,
      name,
      team,
      isWinner,
      score: null,
    });
    const party = {
      ...game("t", { endedAt: "2026-12-21T23:00:00Z" }),
      mode: "teams",
      players: [
        player("Lulu", 1, true),
        player("Lucie", 2, false),
        player("Yannou", 1, true),
        player("Rémi", 2, false),
      ],
    } as GameListItem;

    expect(recentSummaries([party], boardgameOf, 1, day)).toEqual([
      { id: "t", name: "Catan", detail: "Lulu + Yannou · 2026-12-21" },
    ]);
  });

  it("names tied teams with « et », as the history does", () => {
    const player = (name: string, team: number) => ({
      id: name as PlayerId,
      name,
      team,
      isWinner: true,
      score: null,
    });
    const party = {
      ...game("t", { endedAt: "2026-12-22T23:00:00Z" }),
      mode: "teams",
      players: [
        player("Yannou", 1),
        player("Lulu", 2),
        player("Lucie", 1),
        player("Rémi", 2),
      ],
    } as GameListItem;

    expect(recentSummaries([party], boardgameOf, 1, day)).toEqual([
      {
        id: "t",
        name: "Catan",
        detail: "Lucie + Yannou et Lulu + Rémi · 2026-12-22",
      },
    ]);
  });

  it("falls back on the start for a game with no end recorded", () => {
    const summaries = recentSummaries(
      [
        game("a", { startedAt: "2026-09-30T20:00:00Z" }),
        game("b", { endedAt: "2026-10-01T23:00:00Z" }),
        game("c", { startedAt: "2026-09-29T20:00:00Z" }),
      ],
      () => undefined,
      3,
      day,
    );

    expect(summaries).toEqual([
      { id: "b", name: "Partie", detail: "2026-10-01" },
      { id: "a", name: "Partie", detail: "2026-09-30" },
      { id: "c", name: "Partie", detail: "2026-09-29" },
    ]);
  });
});
