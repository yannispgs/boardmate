/**
 * The HTTP security headers Boardmate sends. Pure: the values are built from
 * what the caller passes (the Supabase URL, the request's nonce), never read
 * from the environment here, so `next.config.ts` and the proxy can both use
 * them and the tests can pin them.
 */

/** Where browsers post the Content-Security-Policy violations they see. */
export const CSP_REPORT_PATH = "/api/csp-report";

/** The Reporting API group name `report-to` points at. */
export const CSP_REPORT_GROUP = "csp-endpoint";

/** The OAuth consent page of the Claude connector. */
const CONSENT_PATH = "/oauth/authorize";

/**
 * Where the consent form may lead: any redirect URI a client can register
 * (`mcp_register_client` has the same rule) — https, or http on this machine.
 */
const CONSENT_TARGETS = "https: http://localhost:* http://127.0.0.1:*";

/** Two years, in seconds (the HSTS preload list asks for at least one). */
const HSTS_MAX_AGE = 63_072_000;

/**
 * Browser features the app never uses, refused to the page and to anything it
 * could embed. Left out on purpose: the clipboard (a logo image is pasted),
 * Screen Wake Lock (the play screen stays on), autoplay (the turn sounds).
 * Vibration is not a policy-controlled feature. Only names Chromium knows:
 * it warns in the console about any other.
 */
const DISABLED_FEATURES = [
  "accelerometer",
  "camera",
  "display-capture",
  "geolocation",
  "gyroscope",
  "hid",
  "magnetometer",
  "microphone",
  "midi",
  "payment",
  "serial",
  "usb",
];

export interface HttpHeader {
  key: string;
  value: string;
}

/**
 * The headers that are the same on every response, static files included. The
 * Content-Security-Policy is not one of them: see {@link contentSecurityPolicy}
 * for the pages and {@link staticContentPolicy} for the files.
 */
export function staticSecurityHeaders(): HttpHeader[] {
  return [
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    // A private app: search engines must not list it, sign-in page included.
    // No robots.txt ban on top: a crawler kept out would never read this.
    { key: "X-Robots-Tag", value: "noindex" },
    {
      key: "Strict-Transport-Security",
      value: `max-age=${HSTS_MAX_AGE}; includeSubDomains; preload`,
    },
    {
      key: "Permissions-Policy",
      value: DISABLED_FEATURES.map(feature => `${feature}=()`).join(", "),
    },
  ];
}

/**
 * The Content-Security-Policy of the responses the proxy never sees: the
 * built files, the icons, the sounds, the manifest, the report route. None is
 * a page, so it only matters when one is opened on its own (an SVG is a
 * document) or answers a 404 page: the app's own files, and no inline script.
 *
 * It reports nothing: that 404 page has inline scripts, which are blocked as
 * they should be, and nobody needs to hear of it.
 */
export function staticContentPolicy(): string {
  return [
    `default-src 'self'`,
    `style-src 'self' 'unsafe-inline'`,
    `object-src 'none'`,
    `base-uri 'none'`,
    `form-action 'none'`,
    `frame-ancestors 'none'`,
  ].join("; ");
}

/**
 * The Supabase origin and its WebSocket twin (Realtime), from the project URL:
 * `https://ref.supabase.co` → `wss://ref.supabase.co`; the local stack's
 * `http://127.0.0.1:54321` → `ws://127.0.0.1:54321`.
 */
function supabaseOrigins(supabaseUrl: string): { http: string; ws: string } {
  const { origin, protocol } = new URL(supabaseUrl);
  const wsProtocol = protocol === "https:" ? "wss:" : "ws:";

  return { http: origin, ws: `${wsProtocol}${origin.slice(protocol.length)}` };
}

export interface PolicyOptions {
  /** `NEXT_PUBLIC_SUPABASE_URL`: the API, Auth, Storage and Realtime host. */
  supabaseUrl: string;
  /** The page asked for: the OAuth consent page posts further than others. */
  pathname: string;
  /** This request's nonce, which Next.js puts on every script it renders. */
  nonce: string;
  /** `next dev`: React rebuilds server error stacks with `eval`. */
  dev: boolean;
}

/**
 * The Content-Security-Policy of the pages, enforced: browsers block what it
 * does not allow, and report it.
 *
 * - Scripts: only those carrying the request's nonce (Next.js adds it to its
 *   own) and what they load (`'strict-dynamic'`).
 * - Styles: `'unsafe-inline'`, for the `style` attributes React renders — a
 *   nonce cannot cover an attribute, and alongside one it would void
 *   `'unsafe-inline'`.
 * - Images: any `https:` source — a game logo may be any image URL pasted in —
 *   plus Supabase Storage (plain `http:` on the local stack), `data:` and
 *   `blob:` (logo previews).
 * - Connections: Supabase over HTTP and WebSocket (Realtime), and any `https:`
 *   source, because checking a pasted logo URL reads its first bytes. That
 *   gives nothing `img-src https:` did not already: either lets a script send
 *   a request anywhere.
 * - Forms post to the app only, except on the OAuth consent page: submitted
 *   before hydration, its form is a plain POST answered by a redirect to the
 *   client, and Chrome holds that redirect to `form-action` too.
 */
export function contentSecurityPolicy({
  supabaseUrl,
  pathname,
  nonce,
  dev,
}: PolicyOptions): string {
  const supabase = supabaseOrigins(supabaseUrl);
  const formTargets = pathname === CONSENT_PATH ? ` ${CONSENT_TARGETS}` : "";
  const directives = [
    `default-src 'self'`,
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' 'unsafe-inline'`,
    `img-src 'self' data: blob: ${supabase.http} https:`,
    `font-src 'self'`,
    `connect-src 'self' ${supabase.http} ${supabase.ws} https:`,
    `media-src 'self'`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `form-action 'self'${formTargets}`,
    `frame-ancestors 'none'`,
    `report-uri ${CSP_REPORT_PATH}`,
    `report-to ${CSP_REPORT_GROUP}`,
  ];

  return directives.join("; ");
}

/** The `Reporting-Endpoints` header naming {@link CSP_REPORT_GROUP}. */
export function reportingEndpoints(): string {
  return `${CSP_REPORT_GROUP}="${CSP_REPORT_PATH}"`;
}
