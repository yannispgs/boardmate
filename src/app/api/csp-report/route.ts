import { after } from "next/server";

import { readCappedText } from "@/lib/http/read-capped-text";
import { notifyViolations } from "@/lib/security/csp-notify";
import {
  createReportFilter,
  createTooBigWarning,
  cspViolations,
  MAX_REPORT_BYTES,
} from "@/lib/security/csp-report";

const passes = createReportFilter();
const warnTooBig = createTooBigWarning();

// Where browsers post the violations of the Content-Security-Policy
// (`report-uri` and `report-to`, see src/lib/security/http-headers.ts).
// They post anonymously, so the proxy never sees this path (its matcher leaves
// it out): no session check. The answer is always an empty 204, whatever was
// posted, sent before any database call or e-mail.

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
  ).filter(passes);

  if (violations.length > 0) {
    const at = new Date();
    after(() => notifyViolations(violations, at));
  }

  return new Response(null, { status: 204 });
}
