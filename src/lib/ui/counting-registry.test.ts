import { describe, expect, it, vi } from "vitest";

import {
  agreeToLeave,
  holdCounting,
  isCounting,
  isLeaveAgreed,
  subscribeCounting,
} from "./counting-registry";

describe("counting registry", () => {
  it("remembers that losing the sheet was agreed to", () => {
    expect(isLeaveAgreed()).toBe(false);

    agreeToLeave();
    expect(isLeaveAgreed()).toBe(true);
  });

  it("counts as long as one hold is up, each released once", () => {
    const first = holdCounting();
    const second = holdCounting();

    first();
    first();

    expect(isCounting()).toBe(true);

    second();

    expect(isCounting()).toBe(false);
  });

  it("tells its subscribers until they unsubscribe", () => {
    const listener = vi.fn();
    const stop = subscribeCounting(listener);

    holdCounting()();

    expect(listener).toHaveBeenCalledTimes(2);

    stop();
    holdCounting()();

    expect(listener).toHaveBeenCalledTimes(2);
  });
});
