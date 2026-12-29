import { globSync } from "node:fs";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ALERT_LIMITS,
  type CspViolation,
  createKindFilter,
  createTooBigWarning,
  cspViolations,
  LOG_LIMITS,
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

  it("looks at a hundred items of a batch", () => {
    const batch = Array.from({ length: 150 }, (_, n) =>
      report({ blockedURL: `https://n${n}.example/` }),
    );

    expect(cspViolations(JSON.stringify(batch), HOST)).toHaveLength(100);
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
    "user-script:1:https://x.example/a.user.js",
    "sandbox eval code",
    "resource://gre/modules/a.js",
    "chrome://global/content/a.js",
    "chrome",
  ])("ignores what the browser or an extension causes (%s)", address => {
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
    [`${SITE}/_next/a.js`, "self"],
    [`wss://${HOST}/live`, "self"],
    ["https://203.0.113.7/a", "https://203.0.113.7"],
    [
      "https://d111111abcdef8.cdn.example/",
      "https://d111111abcdef8.cdn.example",
    ],
    ["https://06-12-34-56-78.example/", "unusual"],
    ["https://06.12.34.56.78.example/", "unusual"],
    ["https://+33612345678/", "unusual"],
    ["https://a&b'c.example/", "unusual"],
    ["https://word/", "unusual"],
    ["https://[2001:db8::1]/", "unusual"],
  ])("reduces what was blocked, %j, to %j", (address, expected) => {
    const [found] = cspViolations(legacy({ "blocked-uri": address }), HOST);

    expect(found.blocked).toBe(expected);
  });

  it("keeps the end of a long host, which tells whose it is", () => {
    const host = `${"a".repeat(60)}.${"b".repeat(60)}.evil.example`;
    const [found] = cspViolations(
      legacy({ "blocked-uri": `wss://${host}/x` }),
      HOST,
    );

    expect(found.blocked).toMatch(/^wss:\/\/…a+\.b{60}\.evil\.example$/);
    // What the database accepts.
    expect(found.blocked.length).toBeLessThanOrEqual(100);
  });

  it("names Boardmate itself for frame-ancestors, in every browser", () => {
    for (const blocked of [`${SITE}/games`, "", "https://other.example/"]) {
      const body = legacy({
        "effective-directive": "frame-ancestors",
        "blocked-uri": blocked,
      });

      expect(cspViolations(body, HOST)[0].blocked).toBe("self");
    }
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
    ["/games/some-words", "/games/[id]"],
    ["/games/1/play/2/3", "/games/[id]/play/[id]/…"],
    ["/some-words/games", "other"],
  ])("reduces the page %s to %s", (path, expected) => {
    const body = legacy({ "document-uri": `${SITE}${path}` });

    expect(cspViolations(body, HOST)[0].page).toBe(expected ?? path);
  });
});

describe("the pages of the app", () => {
  const pages = globSync("**/page.tsx", { cwd: "src/app" }).map(file =>
    file.replace(/\/?page\.tsx$/, ""),
  );

  it("finds them", () => {
    expect(pages.length).toBeGreaterThan(20);
  });

  it.each(pages)("are named in full: /%s", route => {
    const path = `/${route}`;
    const body = legacy({ "document-uri": `${SITE}${path}` });
    const kept = path.split("/").slice(0, 5).join("/");

    expect(cspViolations(body, HOST)[0].page).toBe(kept);
  });
});

describe("createKindFilter", () => {
  const kind = (n: number) => ({
    ...EXPECTED,
    blocked: `https://n${n}.example`,
  });

  it("lets each kind through once per window", () => {
    let now = 0;
    const passes = createKindFilter(ALERT_LIMITS, () => now);

    expect(passes(kind(1))).toBe(true);
    expect(passes({ ...kind(1), page: "/", source: "x" })).toBe(false);
    expect(passes({ ...kind(1), directive: "font-src" })).toBe(true);

    now = TEN_MINUTES - 1;
    expect(passes(kind(1))).toBe(false);

    now = TEN_MINUTES;
    expect(passes(kind(1))).toBe(true);
  });

  it.each([
    ["logs", LOG_LIMITS, 150, 200],
    ["alerts", ALERT_LIMITS, 6, 10],
  ])(
    "bounds the %s, with a share for the scripts",
    (_, limits, others, all) => {
      const warn = vi.spyOn(console, "warn").mockReturnValue();
      let now = 0;
      const passes = createKindFilter(limits, () => now);
      const images = Array.from({ length: 1000 }, (_, n) => kind(n));
      const scripts = images.map(image => ({
        ...image,
        directive: "script-src-elem",
      }));

      expect(images.filter(passes)).toHaveLength(others);
      expect(scripts.filter(passes)).toHaveLength(all - others);
      expect(warn).toHaveBeenCalledExactlyOnceWith(limits.warning);

      now = TEN_MINUTES;
      expect(scripts.filter(passes)).toHaveLength(all);
      expect(images.filter(passes)).toHaveLength(0);
      expect(warn).toHaveBeenCalledTimes(2);
    },
  );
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
