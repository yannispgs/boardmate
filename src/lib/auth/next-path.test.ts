import { describe, expect, it } from "vitest";

import { safeNextPath } from "./next-path";

const origin = "https://board-mate.app";

describe("safeNextPath", () => {
  it("keeps a page of the site, with its query and anchor", () => {
    expect(safeNextPath("/games/42/play", origin)).toBe("/games/42/play");
    expect(safeNextPath("/games?tab=ended#top", origin)).toBe(
      "/games?tab=ended#top",
    );
  });

  it("falls back to the home page without a next", () => {
    expect(safeNextPath(null, origin)).toBe("/");
    expect(safeNextPath("", origin)).toBe("/");
  });

  it("refuses what would name another host once glued to the origin", () => {
    expect(safeNextPath("@evil.example", origin)).toBe("/");
    expect(safeNextPath(".evil.example/x", origin)).toBe("/");
  });

  it("refuses a link to another site", () => {
    expect(safeNextPath("https://evil.example", origin)).toBe("/");
    expect(safeNextPath("//evil.example/x", origin)).toBe("/");
    expect(safeNextPath("/\\evil.example", origin)).toBe("/");
    expect(safeNextPath("javascript:alert(1)", origin)).toBe("/");
    expect(safeNextPath("/.//evil.example", origin)).toBe("/");
  });

  it("falls back to the home page on an unreadable host instead of throwing", () => {
    expect(safeNextPath("//[", origin)).toBe("/");
    expect(safeNextPath("//evil:99999", origin)).toBe("/");
  });
});
