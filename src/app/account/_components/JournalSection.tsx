"use client";

import { ErrorText } from "@/components/ErrorText";
import { ListState } from "@/components/ListState";
import { getAccountRepository } from "@/lib/repositories";

import { AccountEventLine } from "./AccountEventLine";
import { useListSection } from "./use-list-section";

const readEvents = () => getAccountRepository().listMyEvents();

/** The account's journal, most recent first. Read only. */
export function JournalSection() {
  const { items, error, loading, empty } = useListSection(
    readEvents,
    "Impossible de lire ton journal.",
  );

  return (
    <>
      <ErrorText message={error} />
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
