import { describe, expect, it } from "vitest";

import { createReportBudget } from "./report-budget";

describe("createReportBudget", () => {
  it("allows 30 reports a minute per account, then starts afresh", () => {
    let now = 1_000;
    const allows = createReportBudget(() => now);
    const first = Array.from({ length: 31 }, () => allows("a"));

    expect(first.filter(Boolean)).toHaveLength(30);
    expect(first.at(-1)).toBe(false);
    expect(allows("b")).toBe(true);

    now += 59_999;

    expect(allows("a")).toBe(false);

    now += 1;

    expect(allows("a")).toBe(true);
  });
});
