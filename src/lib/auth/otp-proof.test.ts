import { describe, expect, it } from "vitest";

import { accessTokenClaims, hasFreshOtpProof } from "@/lib/auth/otp-proof";

const NOW = 1_800_000_000_000;
const nowS = NOW / 1000;

function token(claims: object): string {
  return `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s`;
}

describe("accessTokenClaims", () => {
  it("reads the payload", () => {
    expect(accessTokenClaims(token({ session_id: "s1" })).session_id).toBe(
      "s1",
    );
  });

  it("returns no claims for garbage", () => {
    expect(accessTokenClaims("nope")).toEqual({});
    expect(accessTokenClaims("")).toEqual({});
  });
});

describe("hasFreshOtpProof", () => {
  it("accepts a recent otp login", () => {
    expect(
      hasFreshOtpProof({ amr: [{ method: "otp", timestamp: nowS - 60 }] }, NOW),
    ).toBe(true);
  });

  it("refuses an old otp login", () => {
    expect(
      hasFreshOtpProof(
        { amr: [{ method: "otp", timestamp: nowS - 601 }] },
        NOW,
      ),
    ).toBe(false);
  });

  it("refuses a password login, a missing amr and a future timestamp", () => {
    expect(
      hasFreshOtpProof({ amr: [{ method: "password", timestamp: nowS }] }, NOW),
    ).toBe(false);
    expect(hasFreshOtpProof({}, NOW)).toBe(false);
    expect(
      hasFreshOtpProof(
        { amr: [{ method: "otp", timestamp: nowS + 3600 }] },
        NOW,
      ),
    ).toBe(false);
    expect(hasFreshOtpProof({ amr: [{ method: "otp" }] }, NOW)).toBe(false);
  });
});
