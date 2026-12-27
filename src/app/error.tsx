"use client";

import { useEffect } from "react";

import { ErrorScreen } from "@/components/ErrorScreen";
import { reportError } from "@/lib/errors/report-error";

/**
 * Any screen that failed to render. Says so in one sentence and offers to try
 * again: what was thrown goes to the server logs, never on the screen. (A
 * Server Component's error is logged on the server already; its report from
 * here adds the page and the digest that ties the two together.)
 */
export default function ErrorPage({
  error,
  retry,
}: Readonly<{ error: unknown; retry: () => void }>) {
  useEffect(() => {
    reportError(error, "error-boundary");
  }, [error]);

  return (
    <ErrorScreen message="Quelque chose s'est mal passé." onRetry={retry} />
  );
}
