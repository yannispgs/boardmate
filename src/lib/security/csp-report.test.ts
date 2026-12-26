import { describe, expect, it } from "vitest";

import { cspViolations, parseReport, readCapped } from "./csp-report";

const EXPECTED = {
  documentUrl: "https://board-mate.app/oauth/authorize",
  directive: "img-src",
  blockedUrl: "https://cdn.example/logo.png",
  sourceFile: "https://board-mate.app/_next/static/chunk.js",
  line: 12,
  disposition: "report",
};

function stream(...chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();

  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
}

describe("cspViolations", () => {
  it("reads a report-uri body, without queries or fragments", () => {
    const body = {
      "csp-report": {
        "document-uri": "https://board-mate.app/oauth/authorize?state=s#x",
        "violated-directive": "img-src",
        "blocked-uri": "https://cdn.example/logo.png?token=t",
        "source-file": "https://board-mate.app/_next/static/chunk.js",
        "line-number": 12,
        disposition: "report",
      },
    };

    expect(cspViolations(body)).toEqual([EXPECTED]);
  });

  it("reads a Reporting API batch and skips other report types", () => {
    const body = [
      { type: "deprecation", body: { effectiveDirective: "x" } },
      {
        type: "csp-violation",
        body: {
          documentURL: "https://board-mate.app/oauth/authorize",
          effectiveDirective: "img-src",
          blockedURL: "https://cdn.example/logo.png",
          sourceFile: "https://board-mate.app/_next/static/chunk.js",
          lineNumber: 12,
          disposition: "report",
        },
      },
      { type: "csp-violation", body: "not an object" },
      { type: "csp-violation", body: { blockedURL: "inline" } },
      null,
    ];

    expect(cspViolations(body)).toEqual([EXPECTED]);
  });

  it("keeps keywords, short fields and integer lines only", () => {
    const [found] = cspViolations({
      "csp-report": {
        "effective-directive": "script-src-elem",
        "blocked-uri": "inline",
        "document-uri": "x".repeat(400),
        "line-number": 1.5,
        disposition: 7,
      },
    });

    expect(found.blockedUrl).toBe("inline");
    expect(found.documentUrl).toHaveLength(300);
    expect(found.sourceFile).toBe("");
    expect(found.line).toBeNull();
    expect(found.disposition).toBe("");
  });

  it("caps a batch at ten violations", () => {
    const report = {
      type: "csp-violation",
      body: { effectiveDirective: "img-src" },
    };

    expect(
      cspViolations(Array.from({ length: 20 }, () => report)),
    ).toHaveLength(10);
  });

  it("finds nothing in what is not a report", () => {
    expect(cspViolations(undefined)).toEqual([]);
    expect(cspViolations("text")).toEqual([]);
    expect(cspViolations({ other: 1 })).toEqual([]);
    expect(cspViolations({ "csp-report": [] })).toEqual([]);
    expect(cspViolations({ "csp-report": { "blocked-uri": "x" } })).toEqual([]);
  });
});

describe("parseReport", () => {
  it("parses JSON and gives undefined for anything else", () => {
    expect(parseReport('{"a":1}')).toEqual({ a: 1 });
    expect(parseReport("{not json")).toBeUndefined();
  });
});

describe("readCapped", () => {
  it("reads a body within the cap", async () => {
    expect(await readCapped(stream("ab", "cd"), 4)).toBe("abcd");
  });

  it("gives null for a body over the cap", async () => {
    expect(await readCapped(stream("ab", "cde"), 4)).toBeNull();
  });

  it("reads an absent body as empty", async () => {
    expect(await readCapped(null, 4)).toBe("");
  });
});
