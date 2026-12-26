"use client";

import type { ReactNode } from "react";
import { InfoTip } from "@/components/InfoTip";
import { ChevronRightIcon } from "@/components/icons";
import type { CategoryDef } from "@/lib/domain";
import type { SectionProps } from "./form-section";
import { ScoreSheetEditor } from "./ScoreSheetEditor";
import { TieBreakEditor } from "./TieBreakEditor";

/** A folded block of the scoring section, opened by its caption. */
function Fold({
  summary,
  children,
}: Readonly<{ summary: ReactNode; children: ReactNode }>) {
  return (
    <details className="group flex flex-col gap-2">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-zinc-400">
        <ChevronRightIcon className="h-3.5 w-3.5 transition-transform group-open:rotate-90" />
        {summary}
      </summary>
      <div className="mt-1">{children}</div>
    </details>
  );
}

/**
 * The scoring section's long editors, folded away: the category sheet — on a
 * game scored by categories — and the tie-break rules.
 */
export function ScoreDetails({
  form,
  onChange,
  usage,
  lines,
}: SectionProps<"entry" | "sheet" | "teamPlay" | "tieBreak"> &
  Readonly<{
    /** Games already scored under each category key. */
    usage: Record<string, number>;
    /** The sheet's lines as they will be saved, for the tie-break rules. */
    lines: CategoryDef[] | undefined;
  }>) {
  return (
    <>
      {form.entry === "categories" ? (
        <Fold summary="Détail des catégories">
          <ScoreSheetEditor
            value={form.sheet}
            onChange={sheet => onChange({ sheet })}
            usage={usage}
            teams={form.teamPlay}
          />
        </Fold>
      ) : null}

      <Fold
        summary={
          <>
            Départage des égalités
            {form.tieBreak.length > 0 ? ` (${form.tieBreak.length})` : null}
            <InfoTip label="Ordre des règles de départage">
              <p>
                Les règles sont essayées de haut en bas, dans l&apos;ordre de la
                liste.
              </p>
              <p>
                Chacune écarte les joueurs qu&apos;elle départage&nbsp;: la
                suivante ne s&apos;applique qu&apos;à ceux qui restent, et dès
                qu&apos;il n&apos;en reste qu&apos;un il est vainqueur — les
                règles d&apos;en dessous ne sont alors pas lues.
              </p>
              <p>
                Les flèches ↑ ↓ changent cet ordre. Si la dernière règle laisse
                plusieurs joueurs à égalité, la victoire est partagée.
              </p>
            </InfoTip>
          </>
        }
      >
        <TieBreakEditor
          value={form.tieBreak}
          onChange={tieBreak => onChange({ tieBreak })}
          // The lines as they will be saved: an unnamed one is not.
          lines={lines}
        />
      </Fold>
    </>
  );
}
