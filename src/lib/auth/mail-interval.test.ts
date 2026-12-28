import { describe, expect, it } from "vitest";

import {
  CODE_STILL_VALID,
  deadlineAfterResend,
  formatCountdown,
  MAIL_INTERVAL_MIN,
  MAIL_INTERVAL_S,
  resendDeadline,
  secondsLeft,
} from "./mail-interval";

describe("mail interval", () => {
  it("is 5 minutes, and the minutes follow the seconds", () => {
    expect(MAIL_INTERVAL_S).toBe(300);
    expect(MAIL_INTERVAL_MIN).toBe(5);
    expect(CODE_STILL_VALID).toBe(
      "Un code demandé il y a moins de 5 minutes reste valable s'il n'a pas déjà servi : utilise le dernier reçu. Sinon, attends 5 minutes avant d'en redemander un.",
    );
  });
});

describe("the resend deadline", () => {
  it("falls one interval after the request", () => {
    expect(resendDeadline(1_000)).toBe(1_000 + 300_000);
  });

  it("stands when the same address is asked for again before it", () => {
    const deadline = resendDeadline(0);

    expect(resendDeadline(280_000, deadline)).toBe(deadline);
  });

  it("starts over once the earlier one has passed", () => {
    const deadline = resendDeadline(0);

    expect(resendDeadline(300_000, deadline)).toBe(600_000);
    expect(resendDeadline(420_000, deadline)).toBe(720_000);
  });

  it("counts from the clock, so time spent in the background is counted", () => {
    const deadline = resendDeadline(0);

    expect(secondsLeft(deadline, 0)).toBe(300);
    // Nothing ticked for 2 minutes (phone locked): the clock still moved.
    expect(secondsLeft(deadline, 120_000)).toBe(180);
    expect(secondsLeft(deadline, 299_001)).toBe(1);
  });

  it("never goes below zero", () => {
    expect(secondsLeft(300_000, 300_000)).toBe(0);
    expect(secondsLeft(300_000, 900_000)).toBe(0);
  });
});

describe("the deadline after a resend", () => {
  const passed = 300_000;

  it("starts over when a code was sent", () => {
    expect(deadlineAfterResend({ sent: true }, 420_000, passed)).toBe(720_000);
  });

  it("leaves the button unlocked when the resend failed", () => {
    const deadline = deadlineAfterResend({}, 420_000, passed);

    expect(deadline).toBe(passed);
    expect(secondsLeft(deadline, 420_000)).toBe(0);
  });
});

describe("formatCountdown", () => {
  it("counts minutes and padded seconds", () => {
    expect(formatCountdown(300)).toBe("5:00");
    expect(formatCountdown(299)).toBe("4:59");
    expect(formatCountdown(61)).toBe("1:01");
    expect(formatCountdown(9)).toBe("0:09");
  });

  it("never goes below zero", () => {
    expect(formatCountdown(0)).toBe("0:00");
    expect(formatCountdown(-3)).toBe("0:00");
  });
});
