import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { canSendMail, transportOptions } from "./mailer";

const KEYS = [
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_FROM",
  "SMTP_USER",
  "SMTP_PASS",
] as const;
let previous: Record<string, string | undefined> = {};

beforeEach(() => {
  previous = Object.fromEntries(KEYS.map(key => [key, process.env[key]]));
  for (const key of KEYS) {
    delete process.env[key];
  }
});

afterEach(() => {
  for (const key of KEYS) {
    if (previous[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = previous[key];
    }
  }
});

describe("canSendMail", () => {
  it("takes a relay and a sender", () => {
    Object.assign(process.env, { SMTP_HOST: "127.0.0.1", SMTP_PORT: "54325" });
    expect(canSendMail()).toBe(false);

    process.env.SMTP_FROM = "Boardmate <alerts@boardmate.test>";
    expect(canSendMail()).toBe(true);
  });
});

describe("transportOptions", () => {
  it("demands TLS before sending credentials (Brevo on 587)", () => {
    Object.assign(process.env, {
      SMTP_HOST: "smtp-relay.brevo.com",
      SMTP_PORT: "587",
      SMTP_USER: "user",
      SMTP_PASS: "pass",
    });

    expect(transportOptions()).toEqual(
      expect.objectContaining({
        host: "smtp-relay.brevo.com",
        port: 587,
        secure: false,
        requireTLS: true,
        auth: { user: "user", pass: "pass" },
      }),
    );
  });

  it("speaks TLS from the start on 465", () => {
    Object.assign(process.env, {
      SMTP_HOST: "smtp.example",
      SMTP_PORT: "465",
      SMTP_USER: "user",
      SMTP_PASS: "pass",
    });

    expect(transportOptions()).toEqual(
      expect.objectContaining({ port: 465, secure: true }),
    );
  });

  it("sends without login nor TLS to the local Mailpit", () => {
    Object.assign(process.env, { SMTP_HOST: "127.0.0.1", SMTP_PORT: "54325" });
    const options = transportOptions();

    expect(options).not.toHaveProperty("auth");
    expect(options).not.toHaveProperty("requireTLS");
    expect(options.secure).toBe(false);
  });

  it("gives up within pg_net's 5 seconds", () => {
    Object.assign(process.env, { SMTP_HOST: "127.0.0.1", SMTP_PORT: "54325" });
    const options = transportOptions();

    for (const timeout of [
      options.connectionTimeout,
      options.greetingTimeout,
      options.socketTimeout,
    ]) {
      expect(timeout).toBeGreaterThan(0);
      expect(timeout).toBeLessThan(5000);
    }
  });

  it("refuses to run without SMTP_HOST, saying so", () => {
    process.env.SMTP_PORT = "587";

    expect(() => transportOptions()).toThrow(/SMTP_HOST/);
  });
});
