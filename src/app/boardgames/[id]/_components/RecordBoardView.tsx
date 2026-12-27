"use client";

import { useMemo, useState } from "react";
import { InfoTip } from "@/components/InfoTip";
import { ListState } from "@/components/ListState";
import { LoadError } from "@/components/LoadError";
import { OptionPicker } from "@/components/OptionPicker";
import type { Boardgame } from "@/lib/domain";
import type { BoardRow, RecordEntry } from "@/lib/game/record-board";
import { recordBoard } from "@/lib/game/record-board";
import { scoreDirectionOf } from "@/lib/game/scoring";
import { useGameStats } from "@/lib/hooks/use-game-stats";
import { RecordDetailDialog } from "./RecordDetailDialog";
import { RecordRowList } from "./RecordRowList";
import { TeamRecords } from "./TeamRecords";

/** The cell whose per-player detail is open, with what it takes to name it. */
interface OpenCell {
  row: BoardRow;
  entry: RecordEntry;
  tabLabel: string;
}

/** What the page says of a game that keeps no record at all. */
function nothingTracked(name: string): string {
  return `${name} ne tient aucun record : ni ses scores ni sa durée ne se comparent d'une partie à l'autre.`;
}

/**
 * The records of one game: a tab per set of extensions, a line per table size,
 * and in each the marks standing — or « non attribué » where nobody has played
 * yet, which is the point of enumerating the grid rather than listing what has
 * been achieved. The parties played in teams hold marks of their own, in an
 * « En équipe » rubric under the board, shown only once there is one.
 */
export function RecordBoardView({
  boardgame,
  extensions,
}: Readonly<{
  boardgame: Boardgame;
  /** The extensions the game declares, in their own order. */
  extensions: string[];
}>) {
  const { records, teamRecords, loading, error, reload } = useGameStats();
  const [tabKey, setTabKey] = useState("");
  const [open, setOpen] = useState<OpenCell | null>(null);

  const board = useMemo(
    () => recordBoard({ boardgame, extensions, records }),
    [boardgame, extensions, records],
  );

  const tab = board.tabs.find(t => t.key === tabKey) ?? board.tabs[0];

  // Records already read stay on screen when reading them again failed.
  if (error !== null && records.length + teamRecords.length === 0) {
    return <LoadError message={error} onRetry={reload} />;
  }

  const teams = (
    <TeamRecords
      boardgameId={boardgame.id}
      direction={scoreDirectionOf(boardgame.scoring)}
      teamRecords={teamRecords}
    />
  );

  if (board.metrics.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          {nothingTracked(boardgame.name)}
        </p>
        {teams}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {board.tabs.length > 1 ? (
        <OptionPicker
          variant="chips"
          label="Extensions"
          options={board.tabs.map(t => ({ value: t.key, label: t.label }))}
          value={tab.key}
          onChange={setTabKey}
        />
      ) : null}

      <div className="flex items-center gap-1 text-xs text-zinc-500 dark:text-zinc-400">
        Touche une marque pour voir où chaque joueur en est
        <InfoTip label="Comment lire les records">
          <p>
            Chaque ligne est une <strong>marque à battre</strong>. À gauche, la
            taille de table (<strong>3J</strong> = à trois) et, sur un jeu qui
            se court, l&apos;objectif visé (<strong>15P</strong> = jusqu&apos;à
            15 points).
          </p>
          <p>
            Deux parties ne se comparent que dans la{" "}
            <strong>même configuration</strong> : les mêmes extensions, la même
            taille de table, le même objectif. Une taille de table peut donc
            tenir plusieurs marques — deux courses vers des objectifs différents
            n&apos;ont jamais été la même course.
          </p>
          <p>
            <strong>« Non attribué »</strong> veut dire que personne n&apos;y a
            encore joué — c&apos;est ce qu&apos;il reste à prendre, pas une
            donnée manquante.
          </p>
        </InfoTip>
      </div>

      <ListState
        loading={loading}
        empty={tab.rows.length === 0}
        emptyLabel="Aucune configuration à afficher pour ce jeu."
      >
        <RecordRowList
          rows={tab.rows}
          onOpen={(row, entry) => setOpen({ row, entry, tabLabel: tab.label })}
        />
      </ListState>

      {teams}

      {open === null ? null : (
        <RecordDetailDialog
          row={open.row}
          entry={open.entry}
          tabLabel={open.tabLabel}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}
