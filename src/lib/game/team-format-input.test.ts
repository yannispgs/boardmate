import { describe, expect, it } from "vitest";

import {
  newTeamFormat,
  type TeamFormatInput,
  teamFormatsError,
} from "./team-format-input";

/** A typed format row, two teams by default. */
function row(players: string, teams = "2"): TeamFormatInput {
  return { id: players, players, teams, alternateSeats: false };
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

  it("refuses two formats for the same player count", () => {
    expect(teamFormatsError([row("4"), row("6"), row("4")])).toBe(
      "Un seul format par nombre de joueurs : il y en a deux pour 4 joueurs.",
    );
  });
});
