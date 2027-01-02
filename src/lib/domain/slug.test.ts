import { describe, expect, it } from "vitest";

import { slugFrom } from "./slug";

describe("slugFrom", () => {
  it("lands two spellings of one name on the same key", () => {
    expect(slugFrom("Fête de l'Été")).toBe("fete-de-l-ete");
    expect(slugFrom("  fete de l’ete ! ")).toBe("fete-de-l-ete");
  });

  it("is empty when the name holds no letter and no digit", () => {
    expect(slugFrom("🎲 !")).toBe("");
  });
});
