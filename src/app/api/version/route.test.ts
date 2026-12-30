import { afterEach, describe, expect, it, vi } from "vitest";

import { GET } from "./route";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("GET /api/version", () => {
  it.each([
    ["abc123", "abc123"],
    ["", null],
  ])("names the commit built from %j, never cached", async (built, version) => {
    vi.stubEnv("NEXT_PUBLIC_BUILD_ID", built);

    const response = GET();

    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ version });
  });
});
