import { describe, expect, it } from "vitest";

import {
  addressPauseSeconds,
  isAddressPause,
  isUnknownAddress,
  logFields,
} from "./otp-error";

describe("isUnknownAddress", () => {
  it("reads the refusal codes as « that address is nobody »", () => {
    expect(
      isUnknownAddress({
        code: "otp_disabled",
        message: "Signups not allowed for otp",
      }),
    ).toBe(true);
    expect(
      isUnknownAddress({
        code: "signup_disabled",
        message: "Signups not allowed",
      }),
    ).toBe(true);
  });

  it("falls back on the wording when no code came with it", () => {
    // A server that predates the `code` field still says it in the message,
    // and the answer the screen gives must not depend on that.
    expect(isUnknownAddress({ message: "Signups not allowed for otp" })).toBe(
      true,
    );
    expect(
      isUnknownAddress({ code: null, message: "Signup not allowed" }),
    ).toBe(true);
  });

  it("leaves a genuine breakdown alone", () => {
    expect(
      isUnknownAddress({
        code: "unexpected_failure",
        message: "Error sending confirmation email",
      }),
    ).toBe(false);
    expect(isUnknownAddress({ message: "Database is not available" })).toBe(
      false,
    );
  });
});

describe("isAddressPause", () => {
  const PAUSE =
    "For security purposes, you can only request this after 59 seconds.";

  it("recognises the per-address pause, whatever the interval", () => {
    for (const seconds of [0, 1, 59, 299, 300]) {
      expect(
        isAddressPause({
          code: "over_email_send_rate_limit",
          message: `For security purposes, you can only request this after ${seconds} seconds.`,
        }),
      ).toBe(true);
    }
    // Without the final full stop, and with stray spaces around.
    expect(
      isAddressPause({
        code: "over_email_send_rate_limit",
        message:
          " For security purposes, you can only request this after 5 seconds ",
      }),
    ).toBe(true);
  });

  it("does not take the global cap for it, though the code is the same", () => {
    expect(
      isAddressPause({
        code: "over_email_send_rate_limit",
        message: "email rate limit exceeded",
      }),
    ).toBe(false);
  });

  it("treats a message it does not know as a failure", () => {
    expect(
      isAddressPause({
        code: "over_email_send_rate_limit",
        message: "For security purposes, you can only request this later",
      }),
    ).toBe(false);
    expect(
      isAddressPause({ code: "over_email_send_rate_limit", message: "" }),
    ).toBe(false);
  });

  it("needs the code as well as the wording", () => {
    expect(isAddressPause({ message: PAUSE })).toBe(false);
    expect(isAddressPause({ code: null, message: PAUSE })).toBe(false);
    expect(
      isAddressPause({ code: "over_request_rate_limit", message: PAUSE }),
    ).toBe(false);
  });
});

describe("addressPauseSeconds", () => {
  it("reads the seconds GoTrue says are left", () => {
    expect(
      addressPauseSeconds({
        code: "over_email_send_rate_limit",
        message:
          "For security purposes, you can only request this after 241 seconds.",
      }),
    ).toBe(241);
  });

  it("is null for the global cap and for any other failure", () => {
    expect(
      addressPauseSeconds({
        code: "over_email_send_rate_limit",
        message: "email rate limit exceeded",
      }),
    ).toBeNull();
    expect(
      addressPauseSeconds({
        code: "unexpected_failure",
        message:
          "For security purposes, you can only request this after 5 seconds.",
      }),
    ).toBeNull();
  });
});

describe("logFields", () => {
  it("logs the code and status, never the message", () => {
    expect(
      logFields({
        code: "email_address_invalid",
        status: 400,
        message: 'Email address "ami@example.com" is invalid',
      }),
    ).toEqual({ code: "email_address_invalid", status: 400 });
  });

  it("keeps the message of the send limit, with any address masked", () => {
    const fields = logFields({
      code: "over_email_send_rate_limit",
      status: 429,
      message: 'Sending to "ami@example.com" or <x+y@z.fr> is limited',
    });

    expect(fields).toEqual({
      code: "over_email_send_rate_limit",
      status: 429,
      message: "Sending to [address] or [address] is limited",
    });
    expect(JSON.stringify(fields)).not.toContain("example.com");
  });

  it("masks every address, however it is wrapped, and nothing else", () => {
    const masked = (message: string) =>
      logFields({ code: "over_email_send_rate_limit", message }).message;

    expect(masked("a@b.fr")).toBe("[address]");
    expect(masked("(a@b.fr)\t'c@d.fr',  e@f@g.fr")).toBe(
      "[address]\t[address]  [address]",
    );
    expect(masked("to o'brien@x.fr now")).toBe("to [address] now");
    expect(masked('limit  of "30" (per hour)')).toBe(
      'limit  of "30" (per hour)',
    );
    expect(masked("")).toBe("");
  });

  // Quadratic, this would run for minutes and hit the test's own timeout.
  it("masks a very long message in linear time", () => {
    const word = "a".repeat(1_000_000);

    expect(
      logFields({
        code: "over_email_send_rate_limit",
        message: `${word} ${word}@example.com`,
      }).message,
    ).toBe(`${word} [address]`);
  });

  it("names the error when the server could not be reached", () => {
    // No code then, and a status of 0: the name is all there is to go by.
    expect(
      logFields({
        name: "AuthRetryableFetchError",
        status: 0,
        message: "fetch failed",
      }),
    ).toEqual({ name: "AuthRetryableFetchError", status: 0 });
    expect(
      logFields({
        name: "AuthApiError",
        code: "over_email_send_rate_limit",
        status: 429,
        message: "email rate limit exceeded",
      }),
    ).toEqual({
      name: "AuthApiError",
      code: "over_email_send_rate_limit",
      status: 429,
      message: "email rate limit exceeded",
    });
  });

  it("keeps the global cap's wording as it is", () => {
    expect(
      logFields({
        code: "over_email_send_rate_limit",
        status: 429,
        message: "email rate limit exceeded",
      }),
    ).toEqual({
      code: "over_email_send_rate_limit",
      status: 429,
      message: "email rate limit exceeded",
    });
  });
});
