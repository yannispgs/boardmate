import { afterEach, describe, expect, it, vi } from "vitest";

import {
  blockedUntilLabel,
  blockFailureMessage,
  blockUntil,
  isBlocked,
  OwnerAccountBlockError,
} from "./owner";

// Dates are read on the reader's clock: some tests set the device's zone.
afterEach(() => {
  vi.unstubAllEnvs();
});

const NOW = new Date("2026-12-13T10:00:00Z");
const HOUR = 3_600_000;

describe("blockUntil", () => {
  it.each([
    ["1h", HOUR],
    ["24h", 24 * HOUR],
    ["7d", 7 * 24 * HOUR],
  ] as const)("%s is that long from now", (duration, span) => {
    expect(blockUntil(duration, NOW)).toEqual(new Date(NOW.getTime() + span));
  });

  it("« until unblocked » is infinity", () => {
    expect(blockUntil("forever", NOW)).toBe("infinity");
  });
});

describe("isBlocked", () => {
  it("is blocked while the ban lies ahead", () => {
    expect(isBlocked(new Date(NOW.getTime() + 1), NOW)).toBe(true);
  });

  it("is free with no ban, or an expired one", () => {
    expect(isBlocked(null, NOW)).toBe(false);
    expect(isBlocked(new Date(NOW.getTime() - 1), NOW)).toBe(false);
  });
});

describe("blockedUntilLabel", () => {
  it("says « Jusqu'au déblocage » past fifty years", () => {
    const until = new Date(NOW.getTime() + 100 * 365 * 24 * HOUR);

    expect(blockedUntilLabel(until, NOW)).toBe("Jusqu'au déblocage");
  });

  it("gives the end date, on the reader's clock, otherwise", () => {
    vi.stubEnv("TZ", "America/New_York");
    const until = new Date("2026-12-13T11:00:00Z");

    expect(blockedUntilLabel(until, NOW)).toBe("Jusqu'au 13 déc. 2026, 06:00");
  });
});

describe("blockFailureMessage", () => {
  it("says the owner's own account cannot be blocked", () => {
    expect(blockFailureMessage(new OwnerAccountBlockError())).toBe(
      "Ton propre compte ne peut pas être bloqué.",
    );
  });

  it("says it plainly otherwise", () => {
    expect(blockFailureMessage(new Error("down"))).toBe(
      "Impossible de bloquer ce compte.",
    );
  });
});
