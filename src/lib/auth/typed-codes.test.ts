import { describe, expect, it } from "vitest";

import { codesAfter, NO_CODES } from "./typed-codes";

const TYPED = { old: "123456", new: "" };

describe("the codes typed for an address change", () => {
  it("stay after a resend that was refused: no new code replaced them", () => {
    expect(
      codesAfter(TYPED, "resend", {
        step: "codes",
        error: "Patiente 5 min avant de redemander des codes.",
      }),
    ).toBe(TYPED);
  });

  it("go once new codes were sent", () => {
    expect(codesAfter(TYPED, "resend", { step: "codes" })).toBe(NO_CODES);
  });

  it("stay after a code was checked, right or wrong", () => {
    expect(codesAfter(TYPED, null, { step: "codes" })).toBe(TYPED);
    expect(
      codesAfter(TYPED, null, { step: "codes", error: "Code invalide." }),
    ).toBe(TYPED);
  });

  it("go when the change is cancelled or over", () => {
    expect(codesAfter(TYPED, "cancel", { step: "idle" })).toBe(NO_CODES);
    expect(codesAfter(TYPED, null, { step: "done" })).toBe(NO_CODES);
  });
});
