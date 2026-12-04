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

  it.each([
    ["no next", null],
    ["an empty next", ""],
    // Would name another host once glued to the origin.
    ["a user part", "@evil.example"],
    ["a host suffix", ".evil.example/x"],
    // Another site.
    ["an absolute link", "https://evil.example"],
    ["a protocol-relative link", "//evil.example/x"],
    ["a backslash", "/\\evil.example"],
    ["a script", "javascript:alert(1)"],
    ["a dot segment", "/.//evil.example"],
    // An unreadable host: home, instead of throwing.
    ["a broken host", "//["],
    ["a port out of range", "//evil:99999"],
  ])("falls back to the home page on %s", (_, next) => {
    expect(safeNextPath(next, origin)).toBe("/");
  });
});
