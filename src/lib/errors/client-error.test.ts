import { describe, expect, it } from "vitest";

import {
  CLIENT_ERROR_MAX_BYTES,
  clientErrorLogLine,
  describeClientError,
  isJsonContentType,
  parseClientErrorBody,
} from "./client-error";

describe("describeClientError", () => {
  it("keeps an Error's message, stack and digest", () => {
    const error = Object.assign(new Error("boom"), { digest: "123456" });

    expect(describeClientError(error, "error-boundary", "/games")).toEqual({
      context: "error-boundary",
      path: "/games",
      message: "boom",
      stack: error.stack,
      digest: "123456",
    });
  });

  it("leaves out a missing stack and a digest that is no string", () => {
    const error = Object.assign(new Error("boom"), { digest: 42 });
    error.stack = undefined;

    expect(describeClientError(error, "ctx", "/")).toStrictEqual({
      context: "ctx",
      path: "/",
      message: "boom",
    });
  });

  it("keeps a thrown string as the message", () => {
    expect(describeClientError("nope", "ctx", "/").message).toBe("nope");
  });

  it("only names the type of any other thrown value", () => {
    expect(describeClientError({ secret: 1 }, "ctx", "/").message).toBe(
      "Non-Error thrown (object)",
    );
  });

  it("cuts every field short, saying so", () => {
    const error = new Error("m".repeat(5_000));
    error.stack = "s".repeat(10_000);
    const report = describeClientError(error, "c".repeat(500), "/".repeat(900));

    expect(report.message).toBe(`${"m".repeat(1_000)}…`);
    expect(report.stack).toHaveLength(6_001);
    expect(report.context).toHaveLength(101);
    expect(report.path).toHaveLength(501);
  });

  it("fits under the endpoint's cap even in three-byte characters", () => {
    const error = Object.assign(new Error("€".repeat(5_000)), {
      digest: "€".repeat(500),
    });
    error.stack = "€".repeat(10_000);
    const report = describeClientError(error, "€".repeat(500), "€".repeat(900));
    const bytes = new TextEncoder().encode(JSON.stringify(report)).byteLength;

    expect(bytes).toBeLessThan(CLIENT_ERROR_MAX_BYTES);
  });
});

describe("describeClientError, on addresses", () => {
  const messageOf = (text: string) =>
    describeClientError(text, "ctx", "/").message;

  it("drops a query whatever it holds, even without an address", () => {
    expect(messageOf("Failed: /login?x=(a)secret'secret")).toBe(
      "Failed: /login",
    );
    expect(messageOf("Failed: ?code=secret")).toBe("Failed: ");
  });

  it("keeps a question mark or a hash that is no address", () => {
    expect(messageOf("Really? No #field here")).toBe("Really? No #field here");
  });
});

describe("parseClientErrorBody", () => {
  const report = { context: "ctx", path: "/p", message: "boom" };

  it("reads a report, dropping unknown fields", () => {
    const body = JSON.stringify({ ...report, digest: "d", extra: "x" });

    expect(parseClientErrorBody(body)).toStrictEqual({
      ...report,
      digest: "d",
    });
  });

  it("cuts an over-long field rather than refusing it", () => {
    const body = JSON.stringify({ ...report, stack: "s".repeat(7_000) });

    expect(parseClientErrorBody(body)?.stack).toHaveLength(6_001);
  });

  it.each([
    ["not JSON", "boom"],
    ["JSON of another shape", JSON.stringify({ message: 1 })],
    ["a bare value", "null"],
  ])("refuses %s", (_, body) => {
    expect(parseClientErrorBody(body)).toBeNull();
  });
});

describe("isJsonContentType", () => {
  it.each([
    ["application/json", true],
    ["Application/JSON; charset=utf-8", true],
    ["text/plain", false],
    ["application/jsonp", false],
    [null, false],
  ])("%s → %s", (header, expected) => {
    expect(isJsonContentType(header)).toBe(expected);
  });
});

describe("the addresses in a report", () => {
  const message =
    "Failed: https://boardmate.test/oauth/authorize?state=secret#secret and /login?code=secret";
  const stack =
    "at f (https://boardmate.test/_next/a.js?dpl=secret:12:34)\nat g (/b.js:5:6)";
  const cleaned = {
    message: "Failed: https://boardmate.test/oauth/authorize and /login",
    stack: "at f (https://boardmate.test/_next/a.js:12:34)\nat g (/b.js:5:6)",
  };

  it("lose their query when the browser writes it", () => {
    const error = new Error(message);
    error.stack = stack;

    expect(describeClientError(error, "ctx", "/p")).toMatchObject(cleaned);
  });

  it("lose their query when the server reads it", () => {
    const body = JSON.stringify({ context: "ctx", path: "/p", message, stack });

    expect(parseClientErrorBody(body)).toMatchObject(cleaned);
  });
});

describe("clientErrorLogLine", () => {
  const report = { context: "ctx", path: "/p", message: "a\nforged line" };

  it("writes one line of JSON with the account and the browser", () => {
    const line = clientErrorLogLine(report, {
      userId: "u1",
      userAgent: "Safari",
    });

    expect(line).not.toContain("\n");
    expect(JSON.parse(line.replace(/^client error /, ""))).toEqual({
      ...report,
      userId: "u1",
      userAgent: "Safari",
    });
  });

  it("cuts the user agent short, and leaves it empty when missing", () => {
    const long = clientErrorLogLine(report, {
      userId: "u1",
      userAgent: "x".repeat(900),
    });
    const missing = clientErrorLogLine(report, {
      userId: "u1",
      userAgent: null,
    });

    expect(long).toContain(`"${"x".repeat(500)}…"`);
    expect(missing).toContain('"userAgent":""');
  });
});
