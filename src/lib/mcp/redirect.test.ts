import { describe, expect, it } from "vitest";

import { clientRedirect } from "@/lib/mcp/redirect";

describe("clientRedirect", () => {
  it("adds to the query the redirect URI already has", () => {
    expect(
      clientRedirect("https://x/cb?a=1", { code: "c", state: "s t&u" }),
    ).toBe("https://x/cb?a=1&code=c&state=s+t%26u");
  });

  it("leaves out what is undefined", () => {
    expect(
      clientRedirect("https://x/cb", {
        error: "access_denied",
        state: undefined,
      }),
    ).toBe("https://x/cb?error=access_denied");
  });

  it("gives the state back exactly as it came", () => {
    const state = "é/?#=&+%20 ";
    const url = new URL(clientRedirect("https://x/cb", { code: "c", state }));

    expect(url.searchParams.get("state")).toBe(state);
  });
});
