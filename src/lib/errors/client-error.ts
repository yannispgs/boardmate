import { z } from "@/lib/zod";

/**
 * What the browser tells the server about an error it ran into, so that the
 * details land in the server logs instead of on the screen. The screen only
 * ever says something generic in French; this is where the rest goes.
 */

/** Where the browser posts its reports. */
export const CLIENT_ERROR_ENDPOINT = "/api/client-error";

/**
 * The largest body the endpoint reads. The fields are cut well below it (see
 * {@link LIMITS}): even written in three-byte characters, a report built here
 * fits, so a body over it was not built here.
 */
export const CLIENT_ERROR_MAX_BYTES = 32_768;

/** The longest each field is kept, in characters. */
const LIMITS = {
  context: 100,
  path: 500,
  message: 1_000,
  stack: 6_000,
  digest: 100,
  userAgent: 500,
} as const;

/** One error, as reported by the browser. */
export interface ClientErrorReport {
  /** Which part of the app caught it (« error-boundary », « phase-clocks »…). */
  context: string;
  /** The page it happened on, without its query string. */
  path: string;
  message: string;
  stack?: string;
  /** Next's hash of a Server Component error, to find its server-side log. */
  digest?: string;
}

/** `value`, cut to `max` characters, with an ellipsis saying so. */
function cut(value: string, max: number): string {
  if (value.length <= max) {
    return value;
  }

  return `${value.slice(0, max)}…`;
}

/**
 * `text` with the query and fragment of every URL or path dropped: they can
 * carry a code or a token. A lone query (`?code=…`) goes too; a mere question
 * mark stays. A stack frame keeps its line and column, which come after the
 * query. Word by word, so the cost follows the length of the text.
 */
function withoutQueries(text: string): string {
  return text.replace(/\S+/g, word => {
    const start = word.search(/[?#]/);

    if (start < 0) {
      return word;
    }

    const address = word.slice(0, start);
    const query = word.slice(start);

    if (!address.includes("/") && !query.includes("=")) {
      return word;
    }

    return address + (/:\d+:\d+\)?$/.exec(query)?.[0] ?? "");
  });
}

/** What the browser wrote about the error, short and without secrets. */
function details(value: string, max: number): string {
  return withoutQueries(cut(value, max));
}

/** The optional string fields worth reading off a thrown value. */
function readExtras(error: Error): Pick<ClientErrorReport, "stack" | "digest"> {
  const { digest } = error as { digest?: unknown };

  return {
    ...(error.stack ? { stack: details(error.stack, LIMITS.stack) } : {}),
    ...(typeof digest === "string"
      ? { digest: cut(digest, LIMITS.digest) }
      : {}),
  };
}

/**
 * The report for whatever was thrown. A thrown value need not be an `Error`:
 * a string is kept as the message, anything else is only named by its type —
 * turning an arbitrary object into text can itself throw.
 */
export function describeClientError(
  cause: unknown,
  context: string,
  path: string,
): ClientErrorReport {
  const base = {
    context: cut(context, LIMITS.context),
    path: cut(path, LIMITS.path),
  };

  if (cause instanceof Error) {
    return {
      ...base,
      message: details(cause.message, LIMITS.message),
      ...readExtras(cause),
    };
  }

  const message =
    typeof cause === "string" ? cause : `Non-Error thrown (${typeof cause})`;

  return { ...base, message: details(message, LIMITS.message) };
}

const field = (max: number) =>
  z.string().transform(value => details(value, max));

/** The report as the server accepts it: known fields only, each cut short. */
const ReportSchema = z.object({
  context: field(LIMITS.context),
  path: field(LIMITS.path),
  message: field(LIMITS.message),
  stack: field(LIMITS.stack).optional(),
  digest: field(LIMITS.digest).optional(),
});

/**
 * The report a request body carries, or `null` when it carries none: not JSON,
 * or JSON of another shape. Over-long fields are cut, not refused — a long
 * stack is still worth its first lines.
 */
export function parseClientErrorBody(text: string): ClientErrorReport | null {
  let json: unknown;

  try {
    json = JSON.parse(text);
  } catch {
    return null;
  }

  const report = ReportSchema.safeParse(json);

  return report.success ? report.data : null;
}

/** Whether a `Content-Type` header announces JSON. */
export function isJsonContentType(header: string | null): boolean {
  const type = header?.split(";")[0].trim().toLowerCase();

  return type === "application/json";
}

/**
 * The server log line for a report: one line of JSON, so a stack's newlines
 * or a forged « \n » in a message cannot pass for a log entry of their own.
 */
export function clientErrorLogLine(
  report: ClientErrorReport,
  who: { userId: string; userAgent: string | null },
): string {
  return `client error ${JSON.stringify({
    ...report,
    userId: who.userId,
    userAgent: cut(who.userAgent ?? "", LIMITS.userAgent),
  })}`;
}
