import { describe, expect, it } from "vitest";

import { relativeAgo } from "./relative-time";

const NOW = new Date("2026-12-12T12:00:00Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms);

describe("relativeAgo", () => {
  it("says « à l'instant » under a minute, and for a date in the future", () => {
    expect(relativeAgo(ago(30_000), NOW)).toBe("à l'instant");
    expect(relativeAgo(ago(-5_000), NOW)).toBe("à l'instant");
  });

  it("counts minutes, then hours, then days, rounding down", () => {
    expect(relativeAgo(ago(60_000), NOW)).toBe("il y a 1 min");
    expect(relativeAgo(ago(59 * 60_000 + 59_000), NOW)).toBe("il y a 59 min");
    expect(relativeAgo(ago(3_600_000), NOW)).toBe("il y a 1 h");
    expect(relativeAgo(ago(23 * 3_600_000), NOW)).toBe("il y a 23 h");
    expect(relativeAgo(ago(86_400_000), NOW)).toBe("il y a 1 j");
    expect(relativeAgo(ago(40 * 86_400_000), NOW)).toBe("il y a 40 j");
  });
});
