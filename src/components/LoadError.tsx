"use client";

import { useState } from "react";

import { ErrorText } from "./ErrorText";
import { iconLabelButtonClass } from "./ui";

/**
 * A screen that could not be loaded: what went wrong, and « Réessayer ».
 * Renders nothing without a message.
 *
 * The screen also loads again on its own when the network returns; the button
 * is for a failure that had nothing to do with it.
 */
export function LoadError({
  message,
  onRetry,
}: Readonly<{
  message: string | null;
  /** Reads everything again. Left out, the message stands alone. */
  onRetry?: () => Promise<unknown>;
}>) {
  const [retrying, setRetrying] = useState(false);

  if (message === null) {
    return null;
  }

  async function retry(load: () => Promise<unknown>) {
    setRetrying(true);

    try {
      await load();
    } finally {
      setRetrying(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <ErrorText message={message} />
      {onRetry ? (
        <button
          type="button"
          disabled={retrying}
          onClick={() => void retry(onRetry)}
          className={`${iconLabelButtonClass} disabled:opacity-40`}
        >
          Réessayer
        </button>
      ) : null}
    </div>
  );
}
