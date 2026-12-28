import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  type PendingEmailChange,
  provenChange,
  signOldAddressProof,
} from "./email-change-proof";

const SENT = "2026-12-28T10:00:00.123456Z";
const CHANGE: PendingEmailChange = {
  userId: "user-1",
  oldEmail: "old@example.com",
  newEmail: "new@example.com",
  sentAt: SENT,
};

beforeEach(() => {
  process.env.LOGIN_PASS_SECRET = "secret";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-28T10:30:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

describe("the proof of the current address", () => {
  it("holds for the send it was signed for, whose date it carries as it was read", () => {
    const proof = signOldAddressProof(CHANGE);

    expect(proof.endsWith(`.${SENT}`)).toBe(true);
    expect(provenChange(proof, CHANGE)).toEqual(CHANGE);
  });

  it.each([
    ["another account", { userId: "user-2" }],
    ["another current address", { oldEmail: "older@example.com" }],
    ["another new address", { newEmail: "newer@example.com" }],
    ["another send", { sentAt: "2026-12-28T10:00:00.123457Z" }],
  ])("does not hold for %s", (_name, other) => {
    const proof = signOldAddressProof({ ...CHANGE, ...other });

    expect(provenChange(proof, CHANGE)).toBeNull();
  });

  it("does not hold once the date it carries is another one", () => {
    const later = "2026-12-28T10:00:00.123457Z";
    const proof = signOldAddressProof(CHANGE).replace(SENT, later);

    expect(provenChange(proof, CHANGE)).toBeNull();
    expect(provenChange(proof, { ...CHANGE, sentAt: later })).toBeNull();
  });

  it("does not hold under another secret", () => {
    const proof = signOldAddressProof(CHANGE);
    process.env.LOGIN_PASS_SECRET = "other";

    expect(provenChange(proof, CHANGE)).toBeNull();
  });

  it.each([undefined, "", "short", "é".repeat(43)])(
    "does not hold when it is %j",
    proof => {
      expect(provenChange(proof, CHANGE)).toBeNull();
    },
  );

  it("ends with the codes, one hour after they were sent", () => {
    const proof = signOldAddressProof(CHANGE);

    vi.setSystemTime(new Date("2026-12-28T11:00:00.122Z"));
    expect(provenChange(proof, CHANGE)).toEqual(CHANGE);
    vi.setSystemTime(new Date("2026-12-28T11:00:00.123Z"));
    expect(provenChange(proof, CHANGE)).toBeNull();
  });

  it("does not hold for a send without a readable date", () => {
    const undated = { ...CHANGE, sentAt: "" };

    expect(provenChange(signOldAddressProof(undated), undated)).toBeNull();
  });
});
