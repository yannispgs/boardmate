import { describe, expect, it } from "vitest";

import type { Boardgame } from "@/lib/domain";
import type { BoardgameEntry } from "./boardgame-filters";
import {
  boardgameMeta,
  shownNote,
  sortFigure,
  unknownDurationNote,
} from "./boardgame-labels";

function entry(
  minPlayers: number | null,
  maxPlayers: number | null,
  history: Partial<Omit<BoardgameEntry, "boardgame">> = {},
): BoardgameEntry {
  return {
    boardgame: { minPlayers, maxPlayers } as Boardgame,
    durationMin: null,
    plays: 0,
    lastPlayedAt: null,
    ...history,
  };
}

describe("boardgameMeta", () => {
  it("says the table sizes and the duration", () => {
    expect(boardgameMeta(entry(3, 4, { durationMin: 45 }))).toBe(
      "3–4 joueurs · ~45 min",
    );
  });

  it("says one size once, in the right number", () => {
    expect(boardgameMeta(entry(2, 2))).toBe("2 joueurs");
    expect(boardgameMeta(entry(1, 1))).toBe("1 joueur");
  });

  it("leaves out what is not known", () => {
    expect(boardgameMeta(entry(3, null, { durationMin: 45 }))).toBe("~45 min");
    expect(boardgameMeta(entry(null, 4))).toBe("Aucune info");
  });
});

describe("sortFigure", () => {
  // Midday, so the day reads the same wherever the test runs.
  const played = entry(2, 4, {
    plays: 12,
    lastPlayedAt: "2026-03-05T12:00:00+00:00",
  });

  it("says nothing by name", () => {
    expect(sortFigure(played, "name")).toBeNull();
  });

  it("says the number of parties", () => {
    expect(sortFigure(played, "mostPlayed")).toBe("12 parties");
    expect(sortFigure(entry(2, 4, { ...played, plays: 1 }), "mostPlayed")).toBe(
      "1 partie",
    );
  });

  it("says the day of the last party", () => {
    expect(sortFigure(played, "recentlyPlayed")).toBe(
      "dernière partie le 05/03/2026",
    );
    expect(sortFigure(played, "longestUnplayed")).toBe(
      "dernière partie le 05/03/2026",
    );
  });

  it("says a game was never played", () => {
    expect(sortFigure(entry(2, 4), "mostPlayed")).toBe("jamais joué");
    expect(sortFigure(entry(2, 4), "longestUnplayed")).toBe("jamais joué");
  });

  it("falls back to the count for a party with no date", () => {
    expect(sortFigure(entry(2, 4, { plays: 2 }), "recentlyPlayed")).toBe(
      "2 parties",
    );
  });
});

describe("shownNote", () => {
  it("agrees in number", () => {
    expect(shownNote(0)).toBe("Aucun jeu affiché.");
    expect(shownNote(1)).toBe("1 jeu affiché.");
    expect(shownNote(5)).toBe("5 jeux affichés.");
  });
});

describe("unknownDurationNote", () => {
  it("says nothing of none", () => {
    expect(unknownDurationNote(0)).toBeNull();
  });

  it("agrees in number", () => {
    expect(unknownDurationNote(1)).toBe("1 jeu sans durée connue est masqué.");
    expect(unknownDurationNote(3)).toBe(
      "3 jeux sans durée connue sont masqués.",
    );
  });
});
