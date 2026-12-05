import { describe, expect, it } from "vitest";

import type { RecapMeasure } from "@/lib/game/player-recap";

import { measureHint, measureStanding } from "./recap-measure";

/** A score measure, best at the top: tonight's 90 above every past figure. */
function best(whose: RecapMeasure["whose"]): RecapMeasure {
  return {
    key: "score",
    value: 90,
    past: [40, 60],
    pastMine: [true, whose === "self"],
    whose,
    direction: "highest",
    rank: 1,
    anchor: null,
  };
}

describe("measureStanding", () => {
  it("calls the best his own when the bar reads his parties", () => {
    expect(measureStanding(best("self"))?.text).toBe("sa meilleure");
  });

  it("calls it the best of all when the bar reads everybody's", () => {
    expect(measureStanding(best("everyone"))?.text).toBe("la meilleure");
  });

  it("keeps « la » on everybody's bar even when only his dots are on it", () => {
    const measure = { ...best("everyone"), pastMine: [true, true] };

    expect(measureStanding(measure)?.text).toBe("la meilleure");
  });
});

describe("measureHint", () => {
  it("says whose victories a speed is read on", () => {
    expect(measureHint("speed", "self")).toContain("tes victoires");
    expect(measureHint("speed", "everyone")).toContain(
      "victoires de tous les joueurs",
    );
  });
});
