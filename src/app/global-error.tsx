"use client";

import { useEffect } from "react";

import { ErrorScreen } from "@/components/ErrorScreen";
import { reportError } from "@/lib/errors/report-error";
import "./globals.css";

/**
 * The root layout itself failed: this replaces it, so it brings its own
 * document and styles. Same sentence and same reporting as `error.tsx`.
 */
export default function GlobalError({
  error,
  retry,
}: Readonly<{ error: unknown; retry: () => void }>) {
  useEffect(() => {
    reportError(error, "global-error");
  }, [error]);

  return (
    <html lang="fr" className="h-full antialiased">
      <body className="min-h-full flex flex-col">
        <title>Boardmate</title>
        <ErrorScreen message="Quelque chose s'est mal passé." onRetry={retry} />
      </body>
    </html>
  );
}
