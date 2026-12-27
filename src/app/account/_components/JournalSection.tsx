"use client";

import { ListState } from "@/components/ListState";
import { LoadError } from "@/components/LoadError";
import { getAccountRepository } from "@/lib/repositories";

import { AccountEventLine } from "./AccountEventLine";
import { useListSection } from "./use-list-section";

const readEvents = () => getAccountRepository().listMyEvents();

/** The account's journal, most recent first. Read only. */
export function JournalSection() {
  const { items, error, retry, loading, empty } = useListSection(
    readEvents,
    "Impossible de lire ton journal.",
  );

  return (
    <>
      <LoadError message={error} onRetry={retry} />
      <ListState
        loading={loading}
        empty={empty}
        emptyLabel="Rien dans ton journal pour l'instant."
      >
        <ul className="flex flex-col gap-2">
          {items?.map(event => (
            <AccountEventLine key={event.id} event={event} />
          ))}
        </ul>
      </ListState>
    </>
  );
}
