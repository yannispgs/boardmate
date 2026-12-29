import { after } from "next/server";

import { readCappedText } from "@/lib/http/read-capped-text";
import { notifyViolations } from "@/lib/security/csp-notify";
import {
  ALERT_LIMITS,
  createKindFilter,
  createTooBigWarning,
  cspViolations,
  forAlert,
  LOG_LIMITS,
  MAX_REPORT_BYTES,
} from "@/lib/security/csp-report";

const mayLog = createKindFilter(LOG_LIMITS);
const mayAlert = createKindFilter(ALERT_LIMITS);
const warnTooBig = createTooBigWarning();

// Where browsers post the violations of the Content-Security-Policy
// (`report-uri` and `report-to`, see src/lib/security/http-headers.ts), without
// a session: the proxy's matcher leaves this path out. The answer is always an
// empty 204, sent before any database call or e-mail.

export async function POST(request: Request): Promise<Response> {
  // A body cut short reads as an empty one.
  const raw = await readCappedText(request.body, MAX_REPORT_BYTES).catch(
    () => "",
  );

  if (raw === null) {
    warnTooBig();
  }

  const violations = cspViolations(
    raw ?? "",
    request.headers.get("host"),
  ).filter(mayLog);

  for (const violation of violations) {
    console.warn("csp violation", JSON.stringify(violation));
  }

  const alerts = violations.map(forAlert).filter(mayAlert);

  if (alerts.length > 0) {
    const at = new Date();
    after(() => notifyViolations(alerts, at));
  }

  return new Response(null, { status: 204 });
}
