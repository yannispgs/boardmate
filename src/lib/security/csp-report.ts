/**
 * Reading the Content-Security-Policy violation reports browsers post to
 * `/api/csp-report`. Anyone can post there, so a body is untrusted: anything
 * that does not look like a report is dropped, every kept field is a short
 * string, and URLs lose their query and fragment (a page URL may carry an
 * OAuth `state` or a login `next`) before they reach the logs.
 */

/**
 * Bytes read from a report body at most. One report is about 1 KB, but Chrome
 * may send several dozen in one batch.
 */
export const MAX_REPORT_BYTES = 65_536;

/** Violations kept from one body (the Reporting API may batch several). */
const MAX_VIOLATIONS = 10;

/** Characters kept from any one field. */
const MAX_FIELD = 300;

/** One violation, in the fields worth logging. */
export interface CspViolation {
  documentUrl: string;
  directive: string;
  blockedUrl: string;
  sourceFile: string;
  line: number | null;
  disposition: string;
}

type Fields = Record<string, unknown>;

function isObject(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === "string" ? value.slice(0, MAX_FIELD) : "";
}

/**
 * A URL with its query and fragment cut off. Keywords the browser reports in
 * place of a URL (`inline`, `eval`, `data`) are kept as they are.
 */
function withoutQuery(value: unknown): string {
  return text(value).split(/[?#]/)[0];
}

function lineNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) ? value : null;
}

/** First value present among the field names a report may use. */
function pick(fields: Fields, names: string[]): unknown {
  return names.map(name => fields[name]).find(value => value !== undefined);
}

/**
 * One violation from either format: the legacy `report-uri` one
 * (kebab-case) or the Reporting API one (camelCase). Null when it names no
 * directive — then it is not a report.
 */
function violation(fields: Fields): CspViolation | null {
  const directive = text(
    pick(fields, [
      "effectiveDirective",
      "effective-directive",
      "violated-directive",
    ]),
  );
  if (directive === "") {
    return null;
  }

  return {
    documentUrl: withoutQuery(pick(fields, ["documentURL", "document-uri"])),
    directive,
    blockedUrl: withoutQuery(pick(fields, ["blockedURL", "blocked-uri"])),
    sourceFile: withoutQuery(pick(fields, ["sourceFile", "source-file"])),
    line: lineNumber(pick(fields, ["lineNumber", "line-number"])),
    disposition: text(fields.disposition),
  };
}

/**
 * The violations in a parsed report body: `{ "csp-report": {…} }` sent for
 * `report-uri`, or the Reporting API's array of `{ type: "csp-violation",
 * body: {…} }` sent for `report-to`. Anything else gives none.
 */
export function cspViolations(body: unknown): CspViolation[] {
  if (isObject(body) && isObject(body["csp-report"])) {
    const one = violation(body["csp-report"]);

    return one ? [one] : [];
  }

  if (!Array.isArray(body)) {
    return [];
  }

  return body
    .filter(
      report =>
        isObject(report) &&
        report.type === "csp-violation" &&
        isObject(report.body),
    )
    .map(report => violation(report.body as Fields))
    .filter(found => found !== null)
    .slice(0, MAX_VIOLATIONS);
}

/** A report body as JSON, or undefined when it is not JSON. */
export function parseReport(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

/**
 * A request body as text (empty when absent), read up to `max` bytes. Null when
 * it is longer: the reading stops there, so an oversized post costs no more than
 * `max` bytes of memory.
 */
export async function readCapped(
  body: ReadableStream<Uint8Array> | null,
  max: number,
): Promise<string | null> {
  if (!body) {
    return "";
  }

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;

  for (;;) {
    const { done, value } = await reader.read();

    if (done) {
      break;
    }

    size += value.byteLength;

    if (size > max) {
      await reader.cancel();

      return null;
    }

    chunks.push(value);
  }

  return Buffer.concat(chunks).toString("utf8");
}
