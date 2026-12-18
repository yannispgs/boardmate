import { afterEach, describe, expect, it, vi } from "vitest";

import { localDateTime } from "./local-date";

// Node reads `TZ` again whenever it changes: the device's zone, as a browser
// would have it.
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("localDateTime", () => {
  const AT = new Date("2026-12-13T11:00:00Z");

  it("reads the instant on the reader's own clock (Paris)", () => {
    vi.stubEnv("TZ", "Europe/Paris");

    expect(localDateTime(AT)).toBe("13 déc. 2026, 12:00");
  });

  it("reads the instant on the reader's own clock (New York), not Paris's", () => {
    vi.stubEnv("TZ", "America/New_York");

    expect(localDateTime(AT)).toBe("13 déc. 2026, 06:00");
  });
});
