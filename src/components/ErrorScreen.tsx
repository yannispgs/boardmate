import { CenteredCard } from "@/components/CenteredCard";

const buttonClass =
  "flex-1 rounded-lg px-3 py-2 text-center font-medium transition";

/**
 * What a screen that could not be shown is replaced with: one short sentence,
 * a way to try again when there is one, and a way home. Never the error itself
 * — its message, stack and digest go to the server logs.
 *
 * The way home is a plain link, not `next/link`: after a failure the client
 * router may be what broke, and a full load starts from a clean page.
 */
export function ErrorScreen({
  message,
  onRetry,
}: Readonly<{ message: string; onRetry?: () => void }>) {
  return (
    <CenteredCard title="Boardmate">
      <p className="text-center">{message}</p>

      <div className="flex gap-3">
        {onRetry ? (
          <button
            type="button"
            onClick={onRetry}
            className={`${buttonClass} bg-indigo-600 text-white hover:bg-indigo-500`}
          >
            Réessayer
          </button>
        ) : null}
        <a
          href="/"
          className={`${buttonClass} border border-black/15 hover:bg-black/5 dark:border-white/15 dark:hover:bg-white/5`}
        >
          Retour à l&apos;accueil
        </a>
      </div>
    </CenteredCard>
  );
}
