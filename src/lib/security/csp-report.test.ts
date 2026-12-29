import { afterEach, describe, expect, it, vi } from "vitest";

import {
  type CspViolation,
  createReportFilter,
  createTooBigWarning,
  cspViolations,
} from "./csp-report";

const HOST = "board-mate.app";
const SITE = `https://${HOST}`;
const TEN_MINUTES = 10 * 60_000;

/** A `report-uri` body, as Firefox sends it. */
function legacy(fields: Record<string, unknown>): string {
  return JSON.stringify({
    "csp-report": {
      "document-uri": `${SITE}/games`,
      "effective-directive": "img-src",
      "blocked-uri": "https://cdn.example/logo.png",
      ...fields,
    },
  });
}

/** One item of a Reporting API batch, as Chrome sends it. */
function report(fields: Record<string, unknown> = {}) {
  return {
    type: "csp-violation",
    body: {
      documentURL: `${SITE}/games`,
      effectiveDirective: "img-src",
      blockedURL: "https://cdn.example/logo.png",
      ...fields,
    },
  };
}

const EXPECTED: CspViolation = {
  directive: "img-src",
  blocked: "https://cdn.example",
  page: "/games",
  source: null,
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("cspViolations", () => {
  it("reads a report-uri body, without paths, queries or fragments", () => {
    const body = legacy({
      "document-uri": `${SITE}/games?state=s#x`,
      "blocked-uri": "https://me:key@cdn.example/logo.png?token=t",
    });

    expect(cspViolations(body, HOST)).toEqual([EXPECTED]);
  });

  it("reads the directive's name in an older browser's report", () => {
    const body = legacy({
      "effective-directive": undefined,
      "violated-directive": "img-src 'self' data:",
    });

    expect(cspViolations(body, HOST)).toEqual([EXPECTED]);
  });

  it("reads a Reporting API batch and skips other reports", () => {
    const body = JSON.stringify([
      { type: "deprecation", body: { effectiveDirective: "img-src" } },
      report(),
      { type: "csp-violation", body: "not an object" },
      null,
    ]);

    expect(cspViolations(body, HOST)).toEqual([EXPECTED]);
  });

  it("caps a batch at ten kinds of violation", () => {
    const batch = Array.from({ length: 50 }, (_, n) =>
      report({ blockedURL: `https://n${n}.example/` }),
    );

    expect(cspViolations(JSON.stringify(batch), HOST)).toHaveLength(10);
  });

  it("keeps one of each kind, so that many of one hide no other", () => {
    const images = Array.from({ length: 12 }, (_, n) =>
      report({ blockedURL: `https://cdn.example/${n}.png` }),
    );
    const script = report({
      effectiveDirective: "script-src-elem",
      blockedURL: "https://evil.example/x.js",
    });

    expect(cspViolations(JSON.stringify([...images, script]), HOST)).toEqual([
      EXPECTED,
      {
        ...EXPECTED,
        directive: "script-src-elem",
        blocked: "https://evil.example",
      },
    ]);
  });

  it.each(["", "{not json", '"text"', "{}", "[1]", "null"])(
    "finds nothing in %j",
    body => {
      expect(cspViolations(body, HOST)).toEqual([]);
    },
  );

  it.each(["my-src", "", 7])(
    "drops a report on the directive %j",
    directive => {
      const body = legacy({ "effective-directive": directive });

      expect(cspViolations(body, HOST)).toEqual([]);
    },
  );

  it.each([
    "https://elsewhere.example/games",
    `ftp://${HOST}/games`,
    "about:srcdoc",
    7,
  ])("drops a report on %j, not one of the app's pages", page => {
    expect(cspViolations(legacy({ "document-uri": page }), HOST)).toEqual([]);
  });

  it("drops everything when the request names no host", () => {
    expect(cspViolations(legacy({}), null)).toEqual([]);
    expect(cspViolations(legacy({ "document-uri": "" }), null)).toEqual([]);
  });

  it.each([
    "chrome-extension://abcdef/script.js",
    "moz-extension://abcdef/script.js",
    "safari-web-extension://abcdef/script.js",
    "chrome-extension",
    "webkit-masked-url://hidden/",
  ])("ignores what a browser extension causes (%s)", address => {
    const api = JSON.stringify([report({ sourceFile: address })]);

    expect(cspViolations(legacy({ "blocked-uri": address }), HOST)).toEqual([]);
    expect(cspViolations(legacy({ "source-file": address }), HOST)).toEqual([]);
    expect(cspViolations(api, HOST)).toEqual([]);
  });

  it.each([
    ["inline", "inline"],
    ["eval", "eval"],
    ["data", "data"],
    ["data:image/png;base64,AAAA", "data"],
    [`blob:${SITE}/1234`, "blob"],
    ["wss://live.example:8443/a?b", "wss://live.example:8443"],
    ["", "other"],
    ["anything else", "other"],
    ["house:door", "other"],
    [7, "other"],
    [`https://${"a".repeat(200)}.example/`, `https://${"a".repeat(92)}`],
  ])("reduces what was blocked, %j, to %j", (address, expected) => {
    const [found] = cspViolations(legacy({ "blocked-uri": address }), HOST);

    expect(found.blocked).toBe(expected);
  });

  it.each([
    ["https://me:key@third.example/a/b.js?token=t", "https://third.example"],
    [`${SITE}/_next/a.js`, null],
    ["", null],
    ["inline", null],
    ["data:x", null],
    [7, null],
  ])("says of the code from %j that it came from %j", (address, expected) => {
    const [found] = cspViolations(legacy({ "source-file": address }), HOST);

    expect(found.source).toBe(expected);
  });

  it.each([
    ["/", "/"],
    ["/admin/history/", "/admin/history"],
    ["/tools/board-generator/catan-marins", null],
    ["/games/0b9c1d2e-1111-4222-8333-444455556666/play", "/games/[id]/play"],
    ["/boardgames/42", "/boardgames/[id]"],
    ["/players/Ren%C3%A9", "/players/[id]"],
    [`/games/${"a".repeat(40)}`, "/games/[id]"],
    ["/a/b/c/d/e/f", "/a/b/c/d/…"],
  ])("reduces the page %s to %s", (path, expected) => {
    const body = legacy({ "document-uri": `${SITE}${path}` });

    expect(cspViolations(body, HOST)[0].page).toBe(expected ?? path);
  });
});

describe("createReportFilter", () => {
  const kind = (n: number) => ({
    ...EXPECTED,
    blocked: `https://n${n}.example`,
  });

  it("lets each kind through once per window", () => {
    let now = 0;
    const passes = createReportFilter(() => now);

    expect(passes(kind(1))).toBe(true);
    expect(passes({ ...kind(1), page: "/", source: "x" })).toBe(false);
    expect(passes({ ...kind(1), directive: "font-src" })).toBe(true);

    now = TEN_MINUTES - 1;
    expect(passes(kind(1))).toBe(false);

    now = TEN_MINUTES;
    expect(passes(kind(1))).toBe(true);
  });

  it("lets ten kinds through per window, and says so once", () => {
    const warn = vi.spyOn(console, "warn").mockReturnValue();
    const passes = createReportFilter();
    const passed = Array.from({ length: 1000 }, (_, n) => kind(n)).filter(
      passes,
    );

    expect(passed).toHaveLength(10);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe("createTooBigWarning", () => {
  it("leaves one trace per window, however many reports come", () => {
    const warn = vi.spyOn(console, "warn").mockReturnValue();
    let now = 0;
    const warnTooBig = createTooBigWarning(() => now);

    warnTooBig();
    now = TEN_MINUTES - 1;
    warnTooBig();
    expect(warn).toHaveBeenCalledTimes(1);

    now = TEN_MINUTES;
    warnTooBig();
    expect(warn).toHaveBeenCalledTimes(2);
  });
});
