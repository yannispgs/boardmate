import { describe, expect, it } from "vitest";

import { isAddressChangeRefusal, isGateRefusal } from "./gate-refusal";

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

describe("isAddressChangeRefusal", () => {
  it.each([
    [
      "the address the database did not write",
      { status: 500, message: "Error confirm email" },
      true,
    ],
    [
      "the login gate's refusal",
      { status: 403, message: "Connexion refusée" },
      true,
    ],
    [
      "a wrong or expired code",
      { status: 403, code: "otp_expired", message: "expired" },
      false,
    ],
    [
      "any other failure of the database",
      {
        status: 500,
        message:
          "Unexpected failure, please check server logs for more information",
      },
      false,
    ],
    ["a gateway's error", { status: 502, message: "Bad gateway" }, false],
  ])("tells %s", (_name, failure, refused) => {
    expect(isAddressChangeRefusal(failure)).toBe(refused);
  });
});
