import { describe, expect, it } from "vitest";

import { lockScroll } from "./scroll-lock";

describe("lockScroll", () => {
  it.each([
    ["the last opened closes first", [1, 0]],
    ["the first opened closes first", [0, 1]],
  ])("gives the page back its overflow when %s", (_, order) => {
    const style = { overflow: "auto" };
    const releases = [lockScroll(style), lockScroll(style)];

    releases[order[0]]();

    expect(style.overflow).toBe("hidden");

    releases[order[1]]();

    expect(style.overflow).toBe("auto");
  });

  it("counts a release once", () => {
    const style = { overflow: "" };
    const first = lockScroll(style);
    const second = lockScroll(style);

    first();
    first();

    expect(style.overflow).toBe("hidden");

    second();

    expect(style.overflow).toBe("");
  });
});
