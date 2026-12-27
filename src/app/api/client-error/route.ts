import { getCurrentUser } from "@/lib/auth/session";
import {
  CLIENT_ERROR_MAX_BYTES,
  clientErrorLogLine,
  isJsonContentType,
  parseClientErrorBody,
} from "@/lib/errors/client-error";
import { createReportBudget } from "@/lib/errors/report-budget";
import { readCappedText } from "@/lib/http/read-capped-text";

// Where the browser sends the errors it ran into (`reportError`), so their
// details end up in the server logs and never on a screen. Every answer is
// empty: the caller does not wait on it, and nothing it sent is ever echoed.

const withinBudget = createReportBudget();

function nothing(status: number): Response {
  return new Response(null, { status });
}

export async function POST(request: Request): Promise<Response> {
  if (!isJsonContentType(request.headers.get("content-type"))) {
    return nothing(415);
  }

  if (Number(request.headers.get("content-length")) > CLIENT_ERROR_MAX_BYTES) {
    return nothing(413);
  }

  // Only an account's errors are worth a log line: without a session the
  // report is dropped unread, so the logs cannot be filled by anyone. (The
  // proxy sends a signed-out caller to the login page before it gets here.)
  const user = await getCurrentUser();
  if (user === null || !withinBudget(user.id)) {
    return nothing(204);
  }

  const text = await readCappedText(request.body, CLIENT_ERROR_MAX_BYTES);
  if (text === null) {
    return nothing(413);
  }

  const report = parseClientErrorBody(text);
  if (report === null) {
    return nothing(400);
  }

  console.error(
    clientErrorLogLine(report, {
      userId: user.id,
      userAgent: request.headers.get("user-agent"),
    }),
  );

  return nothing(204);
}
