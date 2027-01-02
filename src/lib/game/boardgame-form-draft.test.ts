import { describe, expect, it } from "vitest";

import { serialiseDraftValue } from "@/lib/ui/form-draft";

import { type BoardgameFormState, formStateOf } from "./boardgame-form";
import {
  BOARDGAME_DRAFT_FIELDS,
  type BoardgameDraft,
  boardgameDraftOf,
  formOfDraft,
  type LogoDraft,
} from "./boardgame-form-draft";

const LOGO: LogoDraft = {
  url: null,
  source: "file",
  urlInput: "",
  editing: true,
  fileName: null,
  unsent: false,
};

/** A form with something in every nested value. */
const FORM: BoardgameFormState = {
  ...formStateOf(null),
  name: "Catan",
  roundLimitByPlayers: { 3: "14" },
  teamPlay: true,
  teamFormats: [
    {
      id: "row-1",
      players: "4",
      maxPlayers: "8",
      teams: "2",
      alternateSeats: true,
      uneven: false,
      teamsOnly: true,
    },
  ],
  boardGenerator: "catan",
  sheet: [
    { key: "roads", label: "Routes", colors: ["#fff"], teamNote: "À deux" },
    {
      label: "Animaux",
      categories: [{ key: "bear", label: "Ours", icon: "bear" }],
      rankBonus: [3, 1],
      showDetail: true,
    },
  ],
  tieBreak: [
    { key: "t1", label: "Routes", source: "category", category: "roads" },
  ],
};

/** What a field's schema makes of a stored value. */
function read(name: keyof BoardgameDraft, value: unknown) {
  return BOARDGAME_DRAFT_FIELDS[name].schema.safeParse(value);
}

describe("boardgame form draft", () => {
  it("takes every field back as it was kept", () => {
    const kept = JSON.parse(JSON.stringify(boardgameDraftOf(FORM, LOGO)));

    for (const name of Object.keys(kept) as Array<keyof BoardgameDraft>) {
      expect(read(name, kept[name]).data).toEqual(kept[name]);
    }
  });

  it("has a field for every value it keeps", () => {
    expect(Object.keys(BOARDGAME_DRAFT_FIELDS).sort()).toEqual(
      Object.keys(boardgameDraftOf(FORM, LOGO)).sort(),
    );
  });

  it("reads the same whatever ids the team formats were given", () => {
    const again = {
      ...FORM,
      teamFormats: FORM.teamFormats.map(format => ({ ...format, id: "row-9" })),
    };

    expect(serialiseDraftValue(boardgameDraftOf(again, LOGO))).toBe(
      serialiseDraftValue(boardgameDraftOf(FORM, LOGO)),
    );
  });

  it("gives the team formats a fresh id on the way back", () => {
    const form = formOfDraft(boardgameDraftOf(FORM, LOGO));

    expect(form.teamFormats).toHaveLength(1);
    expect(form.teamFormats[0]).toMatchObject({
      players: "4",
      teams: "2",
      alternateSeats: true,
    });
    expect(form.teamFormats[0].id).not.toBe("");
    expect(form).not.toHaveProperty("logo");
    expect(form.sheet).toEqual(FORM.sheet);
  });

  it("reads a team format kept before it had its optional settings", () => {
    const old = { players: "4", teams: "2", alternateSeats: true };

    expect(read("teamFormats", [old]).data).toEqual([
      { ...old, maxPlayers: "", uneven: false, teamsOnly: false },
    ]);
  });

  it("keeps the properties of a line it has no schema for", () => {
    const line = { key: "roads", label: "Routes", derived: "stageGoals" };
    const later = [{ ...line, somethingNew: 2 }];

    expect(read("sheet", later).data).toEqual(later);
  });

  it.each([
    ["a line without a label", [{ key: "roads" }]],
    ["a section whose lines are not a list", [{ label: "A", categories: 3 }]],
    [
      "a section mistaken for a line",
      [{ key: "a", label: "A", categories: "x" }],
    ],
    ["colours that are not a list", [{ key: "a", label: "A", colors: "red" }]],
    ["no list at all", "Routes"],
  ])("refuses a sheet holding %s", (_, sheet) => {
    expect(read("sheet", sheet).success).toBe(false);
  });

  it("refuses a value no choice of the form offers", () => {
    expect(read("boardGenerator", "odin").success).toBe(false);
    expect(read("entry", "votes").success).toBe(false);
    expect(read("tieBreak", [{ key: "t", label: "T" }]).success).toBe(false);
    expect(read("logo", { url: null }).success).toBe(false);
  });
});
