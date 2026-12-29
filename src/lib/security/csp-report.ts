/**
 * Reading the Content-Security-Policy violation reports browsers post to
 * `/api/csp-report`. Only reports on the app's own pages are kept, and each
 * field is reduced to a short form that names nobody.
 */
import { z } from "zod";

/**
 * Bytes read from a report body at most. One report is about 1 KB, but Chrome
 * may send several dozen in one batch.
 */
export const MAX_REPORT_BYTES = 65_536;

/** Items of a batch looked at. */
const MAX_ITEMS = 100;

/** Characters read from any one field, and kept from a host. */
const MAX_FIELD = 300;
const MAX_HOST = 90;

/** Path segments kept from a page's address. */
const MAX_SEGMENTS = 4;

/** The directives a browser may name; anything else is not a report. */
const DIRECTIVES = new Set([
  "base-uri",
  "child-src",
  "connect-src",
  "default-src",
  "font-src",
  "form-action",
  "frame-ancestors",
  "frame-src",
  "img-src",
  "manifest-src",
  "media-src",
  "object-src",
  "script-src",
  "script-src-attr",
  "script-src-elem",
  "style-src",
  "style-src-attr",
  "style-src-elem",
  "worker-src",
]);

/**
 * The directives that matter most: they get a share of every limit, here and
 * in `reserve_csp_alert`, which has the same list.
 */
const PRIORITY = new Set([
  "base-uri",
  "connect-src",
  "script-src",
  "script-src-attr",
  "script-src-elem",
]);

/**
 * The words of the app's page addresses. csp-report.test.ts checks that every
 * page of `src/app` is covered.
 */
const PAGE_SEGMENTS = new Set([
  "acces-bloque",
  "account",
  "admin",
  "authorize",
  "board-generator",
  "boardgames",
  "catan",
  "catan-marins",
  "configs",
  "connexions",
  "edit",
  "extensions",
  "faq",
  "feedback",
  "finished",
  "games",
  "history",
  "incidents",
  "login",
  "new",
  "oauth",
  "play",
  "players",
  "records",
  "stats",
  "tools",
  "wheel",
]);

/** What a report names instead of an address: a kind of code, or a scheme. */
const KEYWORDS = new Set([
  "about",
  "blob",
  "data",
  "eval",
  "filesystem",
  "inline",
  "wasm-eval",
]);

const WEB_SCHEMES = new Set(["http:", "https:", "ws:", "wss:"]);

/** The app's own host, in place of its address. */
const SELF = "self";

/** One violation. Its kind is its directive and what was blocked. */
export interface CspViolation {
  directive: string;
  /** An origin, `self`, `unusual`, one of the keywords above, or `other`. */
  blocked: string;
  /** The page's path, identifiers taken out, or `other`. */
  page: string;
  /** The origin of the file that caused it, when it is another site's. */
  source: string | null;
}

/** What makes two violations the same: neither the page nor the source. */
function kindOf({ directive, blocked }: CspViolation): string {
  return `${directive} ${blocked}`;
}

/** A missing field, or one of another type, reads as empty. */
const field = z
  .string()
  .catch("")
  .transform(value => value.slice(0, MAX_FIELD));

/** The body sent for `report-uri`. */
const LegacyReport = z
  .object({
    "csp-report": z.object({
      "document-uri": field,
      "effective-directive": field,
      "violated-directive": field,
      "blocked-uri": field,
      "source-file": field,
    }),
  })
  .transform(({ "csp-report": body }) => ({
    page: body["document-uri"],
    directive: body["effective-directive"] || body["violated-directive"],
    blocked: body["blocked-uri"],
    source: body["source-file"],
  }));

/** One item of the array sent for `report-to` (Reporting API). */
const ApiReport = z
  .object({
    type: z.literal("csp-violation"),
    body: z.object({
      documentURL: field,
      effectiveDirective: field,
      blockedURL: field,
      sourceFile: field,
    }),
  })
  .transform(({ body }) => ({
    page: body.documentURL,
    directive: body.effectiveDirective,
    blocked: body.blockedURL,
    source: body.sourceFile,
  }));

const Report = z.union([LegacyReport, ApiReport]);

type RawViolation = z.infer<typeof Report>;

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

/** What browsers and extensions run by themselves, by scheme or by name. */
const BROWSER_CODE = new Set([
  "chrome",
  "resource",
  "sandbox eval code",
  "user-script",
  "webkit-masked-url",
]);

/**
 * `chrome-extension://…`, `moz-extension://…`, or the scheme alone; Safari
 * hides its extensions' addresses behind `webkit-masked-url://hidden/`.
 */
function fromExtension(address: string): boolean {
  const [scheme] = address.split(":", 1);

  return scheme.endsWith("extension") || BROWSER_CODE.has(scheme);
}

const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const LONG_NUMBER = /\d(?:[.-]?\d){7}/;

/** A domain name without a long number in it, or an IPv4 address. */
function isPlainHost(hostname: string): boolean {
  const labels = hostname.split(".");

  return (
    IPV4.test(hostname) ||
    (labels.length > 1 &&
      labels.every(label => /^[\w-]{1,63}$/.test(label)) &&
      /^[a-z]/.test(labels[labels.length - 1]) &&
      !LONG_NUMBER.test(hostname))
  );
}

/** The end of a host is what tells whose it is. */
function shortHost(host: string): string {
  return host.length > MAX_HOST ? `…${host.slice(1 - MAX_HOST)}` : host;
}

/**
 * The origin of a web address, `self` for the app's own host, `unusual` for a
 * host that is not a plain one, or null for anything else.
 */
function webOrigin(address: string, ownHost: string): string | null {
  const url = URL.canParse(address) ? new URL(address) : null;

  if (!url || !WEB_SCHEMES.has(url.protocol)) {
    return null;
  }

  if (url.host === ownHost) {
    return SELF;
  }

  return isPlainHost(url.hostname)
    ? `${url.protocol}//${shortHost(url.host)}`
    : "unusual";
}

/**
 * The origin of what was blocked. Never its path, which would make each file
 * of one site a kind of its own.
 */
function blockedOrigin(address: string, ownHost: string): string {
  // A keyword stands alone; a scheme comes before a colon.
  const [scheme] = address.split(":", 1);

  return (
    webOrigin(address, ownHost) ?? (KEYWORDS.has(scheme) ? scheme : "other")
  );
}

/**
 * The path of a page, shortened: the app's own words, `[id]` for the rest, or
 * `other` when it does not start like one of the app's pages. Built from its
 * segments, never read back from a URL, which would encode the « … ».
 */
function shortPath(pathname: string): string {
  const segments = pathname.split("/").filter(Boolean);

  if (segments.length > 0 && !PAGE_SEGMENTS.has(segments[0])) {
    return "other";
  }

  const kept = segments
    .slice(0, MAX_SEGMENTS)
    .map(segment => (PAGE_SEGMENTS.has(segment) ? segment : "[id]"));

  if (segments.length > MAX_SEGMENTS) {
    kept.push("…");
  }

  return `/${kept.join("/")}`;
}

function violation(
  raw: RawViolation,
  host: string | null,
): CspViolation | null {
  // An older browser gives the whole directive, its values included.
  const [directive] = raw.directive.split(" ", 1);
  const page = URL.canParse(raw.page) ? new URL(raw.page) : null;

  if (
    !page ||
    page.host !== host ||
    !/^https?:$/.test(page.protocol) ||
    !DIRECTIVES.has(directive) ||
    fromExtension(raw.blocked) ||
    fromExtension(raw.source)
  ) {
    return null;
  }

  const source = webOrigin(raw.source, host);

  return {
    directive,
    // Browsers put the framed page here, or nothing: never the other site.
    blocked:
      directive === "frame-ancestors" ? SELF : blockedOrigin(raw.blocked, host),
    page: shortPath(page.pathname),
    source: source === SELF ? null : source,
  };
}

/**
 * The violations of a report body, in either of its two formats, on the pages
 * served by `host` (the request's own). Those a browser extension causes are
 * left out: the app can do nothing about them. One of each kind is kept, so
 * that a page full of blocked images does not hide a blocked script.
 */
export function cspViolations(
  raw: string,
  host: string | null,
): CspViolation[] {
  const kinds = new Map<string, CspViolation>();

  for (const item of [parseJson(raw)].flat().slice(0, MAX_ITEMS)) {
    const report = Report.safeParse(item).data;
    const found = report ? violation(report, host) : null;

    if (found && !kinds.has(kindOf(found))) {
      kinds.set(kindOf(found), found);
    }
  }

  return [...kinds.values()];
}

const WINDOW_MS = 10 * 60_000;

/** How many kinds of violation a filter lets through per ten minutes. */
interface KindLimits {
  max: number;
  /** Those of `max` kept for {@link PRIORITY}. */
  reserved: number;
  /** Logged once when a kind is turned down. */
  warning: string;
}

/** The violations written to the server logs. */
export const LOG_LIMITS: KindLimits = {
  max: 200,
  reserved: 50,
  warning: "csp violations: too many kinds, some are not logged",
};

/** Those the database is asked about, for an e-mail. */
export const ALERT_LIMITS: KindLimits = {
  max: 10,
  reserved: 4,
  warning: "csp violations: too many kinds, some are not e-mailed",
};

/**
 * Lets each kind of violation through once per ten minutes, within `limits`.
 * It counts for one server instance; the limits common to all of them are the
 * database's (`reserve_csp_alert`).
 */
export function createKindFilter(
  { max, reserved, warning }: KindLimits,
  clock: () => number = Date.now,
): (violation: CspViolation) => boolean {
  const seen = new Set<string>();
  let others = 0;
  let warned = false;
  let windowStart = clock();

  return found => {
    if (clock() - windowStart >= WINDOW_MS) {
      seen.clear();
      others = 0;
      warned = false;
      windowStart = clock();
    }

    const kind = kindOf(found);

    if (seen.has(kind)) {
      return false;
    }

    const priority = PRIORITY.has(found.directive);

    if (seen.size >= max || (!priority && others >= max - reserved)) {
      if (!warned) {
        warned = true;
        console.warn(warning);
      }

      return false;
    }

    seen.add(kind);
    others += priority ? 0 : 1;

    return true;
  };
}

/**
 * The trace a report over {@link MAX_REPORT_BYTES} leaves: one line per ten
 * minutes, however many come.
 */
export function createTooBigWarning(
  clock: () => number = Date.now,
): () => void {
  let last = Number.NEGATIVE_INFINITY;

  return () => {
    if (clock() - last >= WINDOW_MS) {
      last = clock();
      console.warn("csp report ignored: body too big");
    }
  };
}
