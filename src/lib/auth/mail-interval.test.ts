import { describe, expect, it } from "vitest";

import {
  CODE_STILL_VALID,
  formatCountdown,
  MAIL_INTERVAL_MIN,
  MAIL_INTERVAL_S,
} from "./mail-interval";

describe("mail interval", () => {
  it("is 5 minutes, and the minutes follow the seconds", () => {
    expect(MAIL_INTERVAL_S).toBe(300);
    expect(MAIL_INTERVAL_MIN).toBe(5);
    expect(CODE_STILL_VALID).toBe(
      "Un code demandé il y a moins de 5 minutes reste valable : utilise le dernier reçu.",
    );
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
