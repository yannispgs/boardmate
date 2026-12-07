import type { ReactNode } from "react";

/**
 * The narrow, centred page the account meets before it gets to the app: the
 * login, and the consent page of the Claude connector. The die and a title on
 * top, the page's own content below.
 */
export function CenteredCard({
  title,
  subtitle,
  children,
}: Readonly<{ title: string; subtitle?: string; children: ReactNode }>) {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-8 px-6 py-16">
      <header className="flex flex-col items-center gap-2 text-center">
        <span aria-hidden className="text-5xl">
          🎲
        </span>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {subtitle && (
          <p className="text-sm text-zinc-500 dark:text-zinc-400">{subtitle}</p>
        )}
      </header>

      {children}
    </main>
  );
}
