"use client";

import { ErrorText } from "@/components/ErrorText";
import { ListState } from "@/components/ListState";
import { cardClass } from "@/components/ui";
import {
  type AccountEvent,
  accountEventLabel,
  accountEventPlace,
} from "@/lib/domain";
import { getAccountRepository } from "@/lib/repositories";

import { useListSection } from "./use-list-section";

const readEvents = () => getAccountRepository().listMyEvents();

// The friends are in France: Paris time whatever the device's own zone.
const PARIS_DATE = new Intl.DateTimeFormat("fr-FR", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Europe/Paris",
});

/** Where and on what: only a sign-in knows its place, only it and a
 * signed-out device know their device. */
function whereOf(event: AccountEvent): string[] {
  switch (event.kind) {
    case "login":
      return [accountEventPlace(event), event.device];
    case "session_revoked":
      return [event.device];
    default:
      return [];
  }
}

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
            <li key={event.id} className={cardClass}>
              <span className="font-medium">{accountEventLabel(event)}</span>
              <span className="text-xs text-zinc-500 dark:text-zinc-400">
                {[PARIS_DATE.format(event.at), ...whereOf(event)].join(" · ")}
              </span>
            </li>
          ))}
        </ul>
      </ListState>
    </>
  );
}
