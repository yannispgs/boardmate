import { describe, expect, it } from "vitest";

import { createFreshReadings } from "./fresh-readings";

describe("createFreshReadings", () => {
  it("shows readings answered in order", () => {
    const readings = createFreshReadings();

    expect(readings.ask()()).toBe(true);
    expect(readings.ask()()).toBe(true);
  });

  it("drops a reading answered after a newer one", () => {
    const readings = createFreshReadings();
    const older = readings.ask();
    const newer = readings.ask();

    expect(newer()).toBe(true);
    expect(older()).toBe(false);
  });

  it("drops a reading that set out before a write of this phone's, even answered first", () => {
    const readings = createFreshReadings();
    const before = readings.ask();

    readings.wrote();
    const after = readings.ask();

    expect(before()).toBe(false);
    expect(after()).toBe(true);
  });
});
