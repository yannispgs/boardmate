import { readCappedText } from "@/lib/http/read-capped-text";
import {
  cspViolations,
  MAX_REPORT_BYTES,
  parseReport,
} from "@/lib/security/csp-report";

// Where browsers post the violations of the report-only Content-Security-
// Policy (`report-uri` and `report-to`, see src/lib/security/http-headers.ts).
// They post anonymously, so the proxy never sees this path (its matcher leaves
// it out): no session check, no database. Each violation goes to the server
// logs; the answer is always an empty 204, whatever was posted.

export async function POST(request: Request): Promise<Response> {
  const raw = await readCappedText(request.body, MAX_REPORT_BYTES);
  const violations = raw === null ? [] : cspViolations(parseReport(raw));

  for (const violation of violations) {
    console.warn("csp violation", JSON.stringify(violation));
  }

  return new Response(null, { status: 204 });
}
