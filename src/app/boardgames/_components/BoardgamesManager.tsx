"use client";

import Link from "next/link";
import { useState } from "react";
import { ErrorText } from "@/components/ErrorText";
import { ListState } from "@/components/ListState";
import { LoadError } from "@/components/LoadError";
import { ScreenHeader } from "@/components/ScreenHeader";
import { StickyActionBar } from "@/components/StickyActionBar";
import { useConfirm } from "@/components/use-confirm";
import { useSearch } from "@/components/use-search";
import type { Boardgame } from "@/lib/domain";
import { reportError } from "@/lib/errors/report-error";
import { boardgameEntries } from "@/lib/game/boardgame-filters";
import { useBoardgames } from "@/lib/hooks/use-boardgames";
import { useGameStats } from "@/lib/hooks/use-game-stats";
import { useMyPermissions } from "@/lib/hooks/use-my-permissions";
import { BoardgameSections } from "./BoardgameSections";
import { useBoardgameFilter } from "./use-boardgame-filter";

export function BoardgamesManager() {
  const { boardgames, loading, error, reload, setActive } = useBoardgames();

  const stats = useGameStats();

  const [actionError, setActionError] = useState<string | null>(null);
  // Hiding a game and bringing it back are two separate rights, so the two
  // lists do not necessarily carry the same button.
  const { can } = useMyPermissions();
  const { requestConfirm, confirmDialog } = useConfirm();

  // A party played in teams is a party played, and it took its time too.
  const records = [...stats.records, ...stats.teamRecords];
  // Without the history (still loading, unreadable, or not this account's to
  // read) nothing may claim a game was never played.
  const historyKnown =
    can("games.read") &&
    !stats.loading &&
    (stats.error === null || records.length > 0);

  const { query, searchToggle, searchField, clearSearch } = useSearch({
    label: "Rechercher un jeu",
    placeholder: "Nom du jeu",
  });
  const {
    shown,
    sort,
    unknownDuration,
    filterToggle,
    filterPanel,
    clearFilter,
  } = useBoardgameFilter({
    boardgames,
    entries: boardgameEntries(boardgames, records),
    query,
    sortable: historyKnown,
  });

  function clearAll() {
    clearSearch();
    clearFilter();
  }

  async function deactivate(b: Boardgame) {
    setActionError(null);
    try {
      await setActive(b.id, false);
    } catch (cause) {
      reportError(cause, "boardgame-active");
      setActionError("Désactivation impossible. Réessaie.");
    }
  }

  function handleToggle(b: Boardgame, nextActive: boolean) {
    // Reactivating, or hiding a boardgame that was never played, is harmless —
    // do it straight away. Only confirm when deactivating one with games, since
    // it can no longer be deleted.
    if (nextActive) {
      setActive(b.id, true);
      return;
    }
    if (!b.hasGames) {
      deactivate(b);
      return;
    }
    requestConfirm({
      message:
        `Désactiver « ${b.name} » ?\n\n` +
        "Des parties y sont déjà enregistrées : il sortira des sélections mais " +
        "gardera son historique. Tu pourras le réactiver à tout moment.",
      confirmLabel: "Désactiver",
      onConfirm: () => deactivate(b),
    });
  }

  return (
    <>
      <ScreenHeader
        title="Jeux"
        description="La ludothèque du groupe. Ouvre un jeu pour ses réglages, ses extensions et ses records."
        action={
          <div className="flex gap-2">
            {searchToggle}
            {filterToggle}
          </div>
        }
      >
        {searchField}
      </ScreenHeader>

      <div className="flex min-h-0 flex-1 flex-col gap-3">
        <ErrorText message={actionError} />

        <LoadError message={error} onRetry={reload} />

        <LoadError message={stats.error} onRetry={stats.reload} />

        {/* Only the list of games scrolls; the header above and the action bar
            below stay put. */}
        <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto pb-4">
          {filterPanel}

          <ListState
            loading={loading}
            empty={boardgames.length === 0}
            emptyLabel={
              error === null ? <>Aucun jeu pour l&apos;instant.</> : null
            }
          >
            <BoardgameSections
              entries={shown}
              sort={sort}
              unknownDuration={unknownDuration}
              onClear={clearAll}
              onDeactivate={
                can("boardgames.disable")
                  ? b => handleToggle(b, false)
                  : undefined
              }
              onReactivate={
                can("boardgames.enable")
                  ? b => handleToggle(b, true)
                  : undefined
              }
            />
          </ListState>
        </div>

        {can("boardgames.create") ? (
          <StickyActionBar>
            <Link
              href="/boardgames/new"
              className="self-start rounded-lg bg-indigo-600 px-4 py-2 font-medium text-white transition hover:bg-indigo-500"
            >
              + Ajouter un jeu
            </Link>
          </StickyActionBar>
        ) : null}

        {confirmDialog}
      </div>
    </>
  );
}
