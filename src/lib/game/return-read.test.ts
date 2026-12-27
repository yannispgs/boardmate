import { describe, expect, it } from "vitest";

import type { PopulatedGame } from "@/lib/domain";
import { returnRead } from "./return-read";

/** Only what the decision reads: the rest of a party has no say in it. */
const party = (over: Partial<PopulatedGame> = {}) =>
  ({
    status: "ongoing",
    stage: 1,
    phase: 0,
    turn: 3,
    turns: [],
    playStartedAt: "2026-01-01T20:00:00Z",
    ...over,
  }) as unknown as PopulatedGame;

const HEAL = { apply: true, clearError: true };
const LEAVE = { apply: false, clearError: false };

describe("returnRead", () => {
  it("shows whatever comes back when nothing was on screen", () => {
    const shown = { game: null, loadFailed: true, unsaved: false };

    expect(returnRead(shown, party())).toEqual(HEAL);
    expect(returnRead(shown, party({ status: "ended" }))).toEqual(HEAL);
    expect(returnRead(shown, null)).toEqual(HEAL);
  });

  it("refreshes a party that did not move, and leaves the message", () => {
    const shown = { game: party(), loadFailed: false, unsaved: false };

    expect(returnRead(shown, party())).toEqual({
      apply: true,
      clearError: false,
    });
  });

  it("leaves the message of a turn written down that moved nothing", () => {
    const shown = { game: party(), loadFailed: false, unsaved: false };
    const cutShort = party({
      turns: [{}] as unknown as PopulatedGame["turns"],
    });

    expect(returnRead(shown, cutShort).clearError).toBe(false);
  });

  it.each<[string, Partial<PopulatedGame>]>([
    ["the turn", { turn: 4 }],
    ["the stage", { stage: 2 }],
    ["the phase", { phase: 1 }],
    ["the status", { status: "scoring" }],
    ["the launch", { playStartedAt: null }],
  ])("drops the message when %s moved", (_what, over) => {
    const shown = { game: party(), loadFailed: false, unsaved: false };

    expect(returnRead(shown, party(over))).toEqual(HEAL);
  });

  it("keeps the message of an unsaved score, whoever moved the party", () => {
    const shown = { game: party(), loadFailed: false, unsaved: true };

    expect(returnRead(shown, party({ turn: 4 }))).toEqual({
      apply: true,
      clearError: false,
    });
  });

  it.each([true, false])(
    "keeps the party when nothing was read (load failed: %s)",
    loadFailed => {
      const shown = { game: party(), loadFailed, unsaved: false };

      expect(returnRead(shown, null)).toEqual(LEAVE);
    },
  );

  it("does not follow the end of a party, nor swap a finished one", () => {
    const ended = party({ status: "ended" });

    for (const game of [party(), party({ status: "scoring" }), ended]) {
      expect(
        returnRead({ game, loadFailed: false, unsaved: false }, ended),
      ).toEqual(LEAVE);
    }
  });

  it("follows the end when the screen had asked for it and failed", () => {
    const shown = {
      game: party({ status: "scoring" }),
      loadFailed: true,
      unsaved: false,
    };

    expect(returnRead(shown, party({ status: "ended" }))).toEqual(HEAL);
  });
});
