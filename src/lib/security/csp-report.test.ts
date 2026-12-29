import { globSync } from "node:fs";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ALERT_LIMITS,
  type CspViolation,
  createKindFilter,
  createTooBigWarning,
  cspViolations,
  forAlert,
  LOG_LIMITS,
  PRIORITY,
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
    "chrome-untrusted://terminal/a.js",
    "edge://settings/a.js",
    "debugger eval code",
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
    ["https://+33612345678/", "https://+33612345678"],
    ["https://[2001:db8::1]/", "https://[2001:db8::1]"],
    [`${SITE}./_next/a.js`, "self"],
    // The URL parser removes some control characters, and refuses the others.
    ["https://a\n\tb.example/", "https://ab.example"],
    ["https://a\u0000b.example/", "other"],
    ["https://a%0Ab.example/", "other"],
  ])("reduces what was blocked, %j, to %j", (address, expected) => {
    const [found] = cspViolations(legacy({ "blocked-uri": address }), HOST);

    expect(found.blocked).toBe(expected);
  });

  it("bounds the length of a host, and keeps its end", () => {
    const host = `${"a.".repeat(140)}example`;
    const [found] = cspViolations(
      legacy({ "blocked-uri": `wss://${host}/x` }),
      HOST,
    );

    expect(found.blocked).toMatch(/^wss:\/\/….+\.a\.example$/);
    expect(found.blocked).toHaveLength(266);
  });

  it("tells two pages apart", () => {
    const batch = ["/games", "/login", "/games"].map(path =>
      report({ documentURL: `${SITE}${path}` }),
    );

    expect(cspViolations(JSON.stringify(batch), HOST)).toEqual([
      EXPECTED,
      { ...EXPECTED, page: "/login" },
    ]);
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

describe("forAlert", () => {
  it.each([
    // Told in full.
    ["cdn.example", "cdn.example", "cdn.example"],
    ["live.example:8443", "live.example:8443", "live.example:8443"],
    ["evil.example.", "evil.example", "evil.example"],
    ["evil.example.:8443", "evil.example:8443", "evil.example:8443"],
    ["d111111abcdef8.cdn.example", null, "d111111abcdef8.cdn.example"],
    ["site.xn--p1ai", null, "site.xn--p1ai"],
    ["203.0.113.7:8443", null, "203.0.113.7"],
    // Without the labels up to a long number.
    ["cdn12345678.evil.example", null, "….evil.example"],
    ["a.cdn12345678.evil.example", null, "….evil.example"],
    [
      "ec2-203-0-113-77.compute-1.amazonaws.com",
      null,
      "….compute-1.amazonaws.com",
    ],
    ["o4504812345678.ingest.sentry.io", null, "….ingest.sentry.io"],
    ["pub-0123456789abcdef.r2.dev", null, "….r2.dev"],
    ["project-2026-12-28.vercel.app", null, "….vercel.app"],
    ["06.12.34.56.78.evil.example", null, "….evil.example"],
    ["a06.12-34.56_78b.evil.example:81", null, "….evil.example:81"],
    ["06--12__34--56.78.evil.example", null, "….evil.example"],
    ["12345678.a.12345678.evil.example", null, "….evil.example"],
    ["+33612345678.evil.example", null, "….evil.example"],
  ])(
    "tells https://%s in the logs, and in an e-mail",
    (host, logged, mailed) => {
      const [found] = cspViolations(
        legacy({
          "blocked-uri": `https://${host}/a?b`,
          "source-file": `https://${host}/c.js`,
        }),
        HOST,
      );
      const origin = `https://${logged ?? host}`;

      expect(found).toMatchObject({ blocked: origin, source: origin });
      expect(forAlert(found)).toEqual({
        ...found,
        blocked: `https://${mailed}`,
        source: `https://${mailed}`,
      });
    },
  );

  it.each([
    "06-12-34-56-78.example",
    "06.12.34.56.78.example",
    "site.a12345678",
    "+33612345678",
    "a&b'c.example",
    "word",
    "[2001:db8::1]",
  ])("names %s in the logs only", host => {
    const [found] = cspViolations(
      legacy({ "blocked-uri": `https://${host}/a` }),
      HOST,
    );

    expect(found.blocked).toBe(`https://${host}`);
    expect(forAlert(found).blocked).toBe("unusual");
  });

  it("leaves the rest as it is", () => {
    const found = { ...EXPECTED, blocked: "inline" };

    expect(forAlert(found)).toEqual(found);
  });

  it("keeps the end of a long host, within what the database accepts", () => {
    const { blocked } = forAlert({
      ...EXPECTED,
      blocked: `wss://${"a".repeat(60)}.${"b".repeat(60)}.evil.example`,
    });

    expect(blocked).toMatch(/^wss:\/\/…a+\.b{60}\.evil\.example$/);
    expect(blocked.length).toBeLessThanOrEqual(100);
  });
});

describe("the pages of the app", () => {
  const pages = globSync("**/page.tsx", { cwd: "src/app" }).map(file =>
    // A route group, « (name) », is not in the address.
    file.replaceAll(/\([^)]*\)\//g, "").replace(/\/?page\.tsx$/, ""),
  );

  it("finds them", () => {
    expect(pages.length).toBeGreaterThan(20);
  });

  it.each(pages)("are named in full: /%s", route => {
    const path = `/${route}`;
    const body = legacy({ "document-uri": `${SITE}${path}` });
    const kept = path.split("/").slice(0, 5).join("/");

    expect(
      cspViolations(body, HOST)[0].page,
      "add the page's words to PAGE_SEGMENTS (csp-report.ts)",
    ).toBe(kept);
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

  it("tells the pages apart for the logs only", () => {
    const mayLog = createKindFilter(LOG_LIMITS);
    const mayAlert = createKindFilter(ALERT_LIMITS);
    const pages = ["/games", "/login", "/games"].map(page => ({
      ...EXPECTED,
      page,
    }));

    expect(pages.filter(mayLog)).toEqual(pages.slice(0, 2));
    expect(pages.filter(mayAlert)).toEqual(pages.slice(0, 1));
  });

  it("keeps a share for the directives that matter most", () => {
    const warn = vi.spyOn(console, "warn").mockReturnValue();
    const passes = createKindFilter(ALERT_LIMITS);

    expect(Array.from({ length: 7 }, (_, n) => kind(n)).filter(passes)).toEqual(
      Array.from({ length: 6 }, (_, n) => kind(n)),
    );
    expect(passes({ ...EXPECTED, directive: "worker-src" })).toBe(true);
    expect(passes({ ...EXPECTED, directive: "object-src" })).toBe(true);
    expect(passes({ ...EXPECTED, directive: "font-src" })).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    expect([...PRIORITY]).toEqual([
      "base-uri",
      "connect-src",
      "object-src",
      "script-src",
      "script-src-attr",
      "script-src-elem",
      "worker-src",
    ]);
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
