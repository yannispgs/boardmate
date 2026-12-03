import { describe, expect, it } from "vitest";

import { isPreparing } from "./preparation";

const fresh = {
  status: "ongoing" as const,
  playStartedAt: null,
  turns: [],
};

describe("isPreparing", () => {
  it("holds for a game nobody has launched yet", () => {
    expect(isPreparing(fresh)).toBe(true);
  });

  it("ends once the game is launched", () => {
    expect(
      isPreparing({ ...fresh, playStartedAt: "2026-12-04T20:00:00Z" }),
    ).toBe(false);
  });

  it("ends with the first turn recorded, even with no launch date", () => {
    expect(isPreparing({ ...fresh, turns: [{}] })).toBe(false);
  });

  it("never holds for an ended game", () => {
    expect(isPreparing({ ...fresh, status: "ended" })).toBe(false);
  });
});
