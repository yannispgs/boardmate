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

/**
 * Characters read from any one field, and kept from a host: in the logs, as
 * many as a domain name may have; in an e-mail, what `csp_alerts` accepts.
 */
const MAX_FIELD = 300;
const MAX_HOST = 260;
const MAX_MAIL_HOST = 90;

/** Path segments kept from a page's address. */
const MAX_SEGMENTS = 4;

/** The directives a browser may name; anything else is not a report. */
export const DIRECTIVES = new Set([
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
export const PRIORITY = new Set([
  "base-uri",
  "connect-src",
  "object-src",
  "script-src",
  "script-src-attr",
  "script-src-elem",
  "worker-src",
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

/** One violation, as the server logs show it. */
export interface CspViolation {
  directive: string;
  /** An origin, `self`, one of the keywords above, or `other`. */
  blocked: string;
  /** The page's path, identifiers taken out, or `other`. */
  page: string;
  /** The origin of the file that caused it, when it is another site's. */
  source: string | null;
}

/** What makes two violations the same for an e-mail: not the page. */
function alertKind({ directive, blocked }: CspViolation): string {
  return `${directive} ${blocked}`;
}

/** The same for the logs, which tell the pages apart. */
function logKind(found: CspViolation): string {
  return `${alertKind(found)} ${found.page}`;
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
  "chrome-untrusted",
  "debugger eval code",
  "edge",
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

/** The end of a host is what tells whose it is. */
function shortHost(host: string, max: number): string {
  return host.length > max ? `…${host.slice(1 - max)}` : host;
}

/** A host and its port, without the dot a full domain name may end with. */
function hostOf({ hostname, port }: URL): string {
  const name = hostname.replace(/\.$/, "");

  return port ? `${name}:${port}` : name;
}

/**
 * The origin of a web address, `self` for the app's own host, or null for
 * anything else. The URL parser leaves no control character in a host.
 */
function webOrigin(address: string, ownHost: string): string | null {
  const url = URL.canParse(address) ? new URL(address) : null;

  if (!url || !WEB_SCHEMES.has(url.protocol)) {
    return null;
  }

  const host = hostOf(url);

  return host === ownHost
    ? SELF
    : `${url.protocol}//${shortHost(host, MAX_HOST)}`;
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
    page?.host !== host ||
    !/^https?:$/.test(page.protocol) ||
    !DIRECTIVES.has(directive) ||
    fromExtension(raw.blocked) ||
    fromExtension(raw.source)
  ) {
    return null;
  }

  const ownHost = hostOf(page);
  const source = webOrigin(raw.source, ownHost);

  return {
    directive,
    // Browsers put the framed page here, or nothing: never the other site.
    blocked:
      directive === "frame-ancestors"
        ? SELF
        : blockedOrigin(raw.blocked, ownHost),
    page: shortPath(page.pathname),
    source: source === SELF ? null : source,
  };
}

/**
 * The violations of a report body, in either of its two formats, on the pages
 * served by `host` (the request's own). Those a browser extension causes are
 * left out: the app can do nothing about them. One of each kind is kept.
 */
export function cspViolations(
  raw: string,
  host: string | null,
): CspViolation[] {
  const kinds = new Map<string, CspViolation>();

  for (const item of [parseJson(raw)].flat().slice(0, MAX_ITEMS)) {
    const report = Report.safeParse(item).data;
    const found = report ? violation(report, host) : null;

    if (found && !kinds.has(logKind(found))) {
      kinds.set(logKind(found), found);
    }
  }

  return [...kinds.values()];
}

const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}(?=:|$)/;
const DOMAIN = /^(?:[\w-]{1,63}\.)+(?:[a-z]{2,63}|xn--[\w-]{1,59})(?::\d+)?$/;
/** Eight digits or more, wherever the separators fall. */
const LONG_NUMBER = /\d(?:[.:_-]*\d){7,}/g;

/**
 * An origin as an e-mail shows it: an IPv4 address, or a domain name without
 * the labels up to its last long number (`https://….site.example`). `unusual`
 * when no domain name is left.
 */
function mailOrigin(origin: string): string {
  const [scheme, host] = origin.split("//");

  if (!host) {
    return origin;
  }

  const ip = IPV4.exec(host);

  if (ip) {
    return `${scheme}//${ip[0]}`;
  }

  let start = 0;

  for (const { 0: number, index } of host.matchAll(LONG_NUMBER)) {
    const dot = host.indexOf(".", index + number.length);
    start = dot === -1 ? host.length : dot + 1;
  }

  const end = host.slice(start);
  const shown = start > 0 ? `….${end}` : end;

  return DOMAIN.test(end)
    ? `${scheme}//${shortHost(shown, MAX_MAIL_HOST)}`
    : "unusual";
}

/** A violation as an e-mail tells it. */
export function forAlert(found: CspViolation): CspViolation {
  return {
    ...found,
    blocked: mailOrigin(found.blocked),
    source: found.source && mailOrigin(found.source),
  };
}

const WINDOW_MS = 10 * 60_000;

/** How many kinds of violation a filter lets through per ten minutes. */
interface KindLimits {
  kindOf: (violation: CspViolation) => string;
  max: number;
  /** Those of `max` kept for {@link PRIORITY}. */
  reserved: number;
  /** Logged once when a kind is turned down. */
  warning: string;
}

/** The violations written to the server logs. */
export const LOG_LIMITS: KindLimits = {
  kindOf: logKind,
  max: 200,
  reserved: 50,
  warning: "csp violations: too many kinds, some are not logged",
};

/** Those the database is asked about, for an e-mail ({@link forAlert}). */
export const ALERT_LIMITS: KindLimits = {
  kindOf: alertKind,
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
  { kindOf, max, reserved, warning }: KindLimits,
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
