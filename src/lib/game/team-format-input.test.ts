import { describe, expect, it } from "vitest";

import {
  newTeamFormat,
  type TeamFormatInput,
  teamFormatInputOf,
  teamFormatOf,
  teamFormatsError,
  withUnevenTeams,
} from "./team-format-input";

/** A typed format row, two teams by default. */
function row(
  players: string,
  teams = "2",
  patch: Partial<TeamFormatInput> = {},
): TeamFormatInput {
  return { ...newTeamFormat(), players, teams, ...patch };
}

describe("newTeamFormat", () => {
  it("opens a blank row for two teams, with a key of its own", () => {
    const first = newTeamFormat();
    const second = newTeamFormat();

    expect(first).toMatchObject({
      players: "",
      teams: "2",
      alternateSeats: false,
    });
    expect(first.id).not.toBe(second.id);
  });
});

describe("teamFormatInputOf / teamFormatOf", () => {
  it.each([
    ["Symbiose", { players: 4, teams: 2, alternateSeats: true }],
    [
      "Code Names",
      {
        players: 4,
        maxPlayers: 12,
        teams: 2,
        alternateSeats: false,
        uneven: true,
        teamsOnly: true,
      },
    ],
  ])("saves %s's format exactly as it was opened", (_name, format) => {
    // toStrictEqual: a key that changes nothing is not stored as undefined.
    expect(teamFormatOf(teamFormatInputOf(format))).toStrictEqual(format);
  });

  it("leaves out a highest player count that is the lowest one", () => {
    expect(teamFormatOf(row("4", "2", { maxPlayers: "4" }))).toStrictEqual({
      players: 4,
      teams: 2,
      alternateSeats: false,
    });
  });

  it("never saves uneven teams as seated turn about", () => {
    const both = row("5", "2", { uneven: true, alternateSeats: true });

    expect(teamFormatOf(both).alternateSeats).toBe(false);
  });
});

describe("withUnevenTeams", () => {
  it("gives the alternating seats up when the teams may be uneven", () => {
    expect(withUnevenTeams(true)).toEqual({
      uneven: true,
      alternateSeats: false,
    });
    expect(withUnevenTeams(false)).toEqual({ uneven: false });
  });
});

describe("teamFormatsError", () => {
  it("lets well-formed formats through", () => {
    expect(teamFormatsError([row("4"), row("6", "3")])).toBeNull();
    expect(teamFormatsError([])).toBeNull();
  });

  it("refuses a format whose teams are not all of one size", () => {
    const error = "Les équipes doivent être de même taille (au moins 2).";

    expect(teamFormatsError([row("5")])).toBe(error);
    expect(teamFormatsError([row("")])).toBe(error);
    expect(teamFormatsError([row("4", " ")])).toBe(error);
    expect(teamFormatsError([row("4.5")])).toBe(error);
    expect(teamFormatsError([row("4", "1.5")])).toBe(error);
    expect(teamFormatsError([row("4", "1")])).toBe(error);
    expect(teamFormatsError([row("3")])).toBe(error);
  });

  it("takes a range of player counts, uneven teams at an odd one", () => {
    expect(teamFormatsError([row("4", "2", { maxPlayers: "8" })])).toBeNull();
    expect(
      teamFormatsError([row("5", "2", { maxPlayers: "11", uneven: true })]),
    ).toBeNull();
  });

  it("refuses uneven teams that can't all have two players", () => {
    const error = "Au moins 2 joueurs par équipe.";

    expect(teamFormatsError([row("3", "2", { uneven: true })])).toBe(error);
    expect(teamFormatsError([row("", "2", { uneven: true })])).toBe(error);
    expect(teamFormatsError([row("4", "1", { uneven: true })])).toBe(
      "Il faut au moins 2 équipes.",
    );
  });

  it("refuses a range equal teams can't split at its end, or upside down", () => {
    expect(teamFormatsError([row("4", "2", { maxPlayers: "7" })])).toBe(
      "Les équipes doivent être de même taille (au moins 2).",
    );
    expect(teamFormatsError([row("6", "2", { maxPlayers: "4" })])).toBe(
      "Le nombre de joueurs maximum d'un format ne peut pas être plus petit que son minimum.",
    );
  });

  it("refuses a format inside another one's range", () => {
    expect(
      teamFormatsError([
        row("4", "2", { maxPlayers: "12", uneven: true }),
        row("6"),
      ]),
    ).toBe(
      "Un seul format par nombre de joueurs : il y en a deux pour 6 joueurs.",
    );
  });

  it("refuses two formats for the same player count", () => {
    expect(teamFormatsError([row("4"), row("6"), row("4")])).toBe(
      "Un seul format par nombre de joueurs : il y en a deux pour 4 joueurs.",
    );
  });
});
