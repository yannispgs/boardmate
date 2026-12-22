import { describe, expect, it } from "vitest";

import { isGateRefusal } from "./gate-refusal";

describe("isGateRefusal", () => {
  it("is the login gate's refusal: 403 « Connexion refusée »", () => {
    expect(
      isGateRefusal({
        status: 403,
        code: "unknown",
        message: "Connexion refusée",
      }),
    ).toBe(true);
  });

  it("is not a wrong or expired code, which GoTrue also answers with 403", () => {
    expect(
      isGateRefusal({
        status: 403,
        code: "otp_expired",
        message: "Token has expired or is invalid",
      }),
    ).toBe(false);
  });

  it("is not any other failure", () => {
    expect(isGateRefusal({ status: 400, message: "Connexion refusée" })).toBe(
      false,
    );
    expect(isGateRefusal(null)).toBe(false);
  });
});
