import { describe, expect, it, vi } from "vitest";

import type { ScoringLock } from "@/lib/repositories/types";
import { createScoringClaims, NOBODY } from "./scoring-claims";

const MINE: ScoringLock = { holder: "me", lockedAt: new Date(0) };
const THEIRS: ScoringLock = { holder: "other", lockedAt: new Date(0) };

/** A database whose answers come back only when the test says so. */
function setUp() {
  const claims: ((lock: ScoringLock) => void)[] = [];
  const releases: (() => void)[] = [];
  const port = {
    claim: vi.fn(
      () => new Promise<ScoringLock>(resolve => claims.push(resolve)),
    ),
    release: vi.fn(() => new Promise<void>(resolve => releases.push(resolve))),
    releaseOnExit: vi.fn(),
  };
  const shown: ScoringLock[] = [];
  const asking: boolean[] = [];
  const subject = createScoringClaims(
    port,
    lock => shown.push(lock),
    value => asking.push(value),
  );
  // Lets every answer already given reach its awaiting code.
  const settle = () => new Promise(resolve => setTimeout(resolve, 0));

  return { port, subject, claims, releases, shown, asking, settle };
}

describe("createScoringClaims", () => {
  it("shows the answer to a claim and says whether this phone holds the form", async () => {
    const { subject, claims, shown, settle } = setUp();

    const claimed = subject.claim();
    await settle();
    claims[0](MINE);

    await expect(claimed).resolves.toBe(true);
    expect(shown).toEqual([MINE]);
  });

  it("is asking while a claim made by opening the sheet is on its way", async () => {
    const { subject, claims, asking, settle } = setUp();

    const claimed = subject.claim();
    expect(asking).toEqual([true]);

    claims[0](MINE);
    await claimed;
    await settle();

    expect(asking).toEqual([true, false]);
  });

  it("is not asking during a take-over, whose sheet opens only once given", async () => {
    const { subject, claims, asking } = setUp();

    const claimed = subject.claim({ takeOver: true });
    expect(asking).toEqual([false]);

    claims[0](THEIRS);
    await expect(claimed).resolves.toBe(false);
  });

  it("gives back the form a claim on its way brings back", async () => {
    const { port, subject, claims, releases, shown, settle } = setUp();

    void subject.claim();
    const released = subject.release();
    await settle();
    expect(port.release).not.toHaveBeenCalled();

    claims[0](MINE);
    await settle();
    expect(port.release).toHaveBeenCalledTimes(1);

    releases[0]();
    await released;
    expect(shown).toEqual([MINE, NOBODY]);
  });

  it("does not give back a form it was refused", async () => {
    const { port, subject, claims, settle } = setUp();

    void subject.claim();
    const released = subject.release();
    claims[0](THEIRS);
    await released;
    await settle();

    expect(port.release).not.toHaveBeenCalled();
  });

  it("drops a release overtaken by a newer claim (open, cancel, open again)", async () => {
    const { port, subject, claims, shown, settle } = setUp();

    void subject.claim();
    const released = subject.release();
    const again = subject.claim();

    claims[0](MINE);
    await released;
    claims[1](MINE);
    await expect(again).resolves.toBe(true);
    await settle();

    expect(port.release).not.toHaveBeenCalled();
    expect(shown.at(-1)).toEqual(MINE);
  });

  it("keeps the form a newer claim got while the release was on its way", async () => {
    const { port, subject, claims, releases, shown, settle } = setUp();

    void subject.claim();
    claims[0](MINE);
    await settle();

    const released = subject.release();
    await settle();
    expect(port.release).toHaveBeenCalledTimes(1);

    const again = subject.claim();
    claims[1](MINE);
    await again;
    releases[0]();
    await released;

    expect(shown.at(-1)).toEqual(MINE);
  });

  it("gives the form back when the page goes away, even with a claim on its way", () => {
    const { port, subject } = setUp();

    subject.leavePage();
    expect(port.releaseOnExit).not.toHaveBeenCalled();

    void subject.claim();
    subject.leavePage();
    expect(port.releaseOnExit).toHaveBeenCalledTimes(1);
  });

  it("gives back, after leaving the screen, the form a claim on its way brings back", async () => {
    const { port, subject, claims, settle } = setUp();

    void subject.claim();
    subject.leaveScreen();
    expect(port.release).not.toHaveBeenCalled();

    claims[0](MINE);
    await settle();
    expect(port.release).toHaveBeenCalledTimes(1);
  });

  it("gives the form back when leaving the screen while holding it", async () => {
    const { port, subject, claims, settle } = setUp();

    void subject.claim();
    claims[0](MINE);
    await settle();

    subject.leaveScreen();
    expect(port.release).toHaveBeenCalledTimes(1);
  });

  it("gives nothing back on leaving when it holds nothing", () => {
    const { port, subject } = setUp();

    subject.show(THEIRS);
    subject.leaveScreen();
    subject.leavePage();

    expect(port.release).not.toHaveBeenCalled();
    expect(port.releaseOnExit).not.toHaveBeenCalled();
  });
  it("gives nothing back after a claim that failed", async () => {
    const { port, subject, settle } = setUp();

    port.claim.mockRejectedValueOnce(new Error("offline"));
    const claimed = subject.claim();
    const released = subject.release();
    subject.leaveScreen();

    await expect(claimed).rejects.toThrow("offline");
    await released;
    await settle();

    expect(port.release).not.toHaveBeenCalled();
  });
  it("gives nothing back, after leaving the screen, when the claim on its way is refused", async () => {
    const { port, subject, claims, settle } = setUp();

    void subject.claim();
    subject.leaveScreen();
    claims[0](THEIRS);
    await settle();

    expect(port.release).not.toHaveBeenCalled();
  });
});
