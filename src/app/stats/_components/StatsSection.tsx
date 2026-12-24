import type { ReactNode } from "react";

/** A titled block of the stats tab; `id` names its heading, for a region. */
export function StatsSection({
  title,
  id,
  children,
}: Readonly<{ title: ReactNode; id?: string; children: ReactNode }>) {
  return (
    <div className="flex flex-col gap-3">
      <h2
        id={id}
        className="flex items-center gap-1 text-sm font-medium text-zinc-500 dark:text-zinc-400"
      >
        {title}
      </h2>
      {children}
    </div>
  );
}
