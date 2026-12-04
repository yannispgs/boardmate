import { describe, expect, it } from "vitest";

import { stopOffer } from "./stop-offer";

const open = {
  roundLimit: null,
  roundEnd: false,
  turnCountVaries: false,
};

describe("stopOffer", () => {
  it("offers the end on the last seat of the last lap only, for a fixed length", () => {
    const cascadia = { ...open, seatCount: 3, roundLimit: 2 };

    expect(stopOffer({ ...cascadia, turn: 5 })).toBe("hidden");
    expect(stopOffer({ ...cascadia, turn: 3 })).toBe("hidden");
    expect(stopOffer({ ...cascadia, turn: 6 })).toBe("plain");
  });

  it("offers it on the last seat of every lap, for a game that plays the lap out", () => {
    const splendor = { ...open, seatCount: 3, roundEnd: true };

    expect(stopOffer({ ...splendor, turn: 1 })).toBe("hidden");
    expect(stopOffer({ ...splendor, turn: 3 })).toBe("plain");
    expect(stopOffer({ ...splendor, turn: 6 })).toBe("plain");
  });

  it("always offers it, asking first, for a game that stops at once", () => {
    const catan = { ...open, seatCount: 4 };

    expect(stopOffer({ ...catan, turn: 1 })).toBe("confirm");
    expect(stopOffer({ ...catan, turn: 4 })).toBe("confirm");
  });

  it("always offers it when the party may stop mid-lap, whatever its length", () => {
    expect(
      stopOffer({
        ...open,
        turn: 2,
        seatCount: 3,
        roundLimit: 8,
        turnCountVaries: true,
      }),
    ).toBe("confirm");
    expect(
      stopOffer({
        ...open,
        turn: 2,
        seatCount: 3,
        roundEnd: true,
        turnCountVaries: true,
      }),
    ).toBe("confirm");
  });

  it("treats a game played all at once as one seat a lap", () => {
    expect(stopOffer({ ...open, turn: 4, seatCount: 1, roundEnd: true })).toBe(
      "plain",
    );
  });
});
