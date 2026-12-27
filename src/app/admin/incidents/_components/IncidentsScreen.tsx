"use client";

import Link from "next/link";

import { useListSection } from "@/app/account/_components/use-list-section";
import { ListState } from "@/components/ListState";
import { LoadError } from "@/components/LoadError";
import { cardClass } from "@/components/ui";
import {
  accountEventPlace,
  deviceLabel,
  incidentActionsLabel,
  incidentIpLabel,
  incidentKindLabel,
  localDateTime,
  type SecurityIncident,
} from "@/lib/domain";
import { getOwnerRepository } from "@/lib/repositories";

import { IncidentStateBadge } from "./IncidentStateBadge";

const readIncidents = () => getOwnerRepository().incidents();

/** Every incident, most recent first; each opens its own page. */
export function IncidentsScreen() {
  const { items, error, retry, loading, empty } = useListSection(
    readIncidents,
    "Impossible de lire les incidents.",
  );

  return (
    <div className="flex flex-col gap-3">
      <LoadError message={error} onRetry={retry} />
      <ListState loading={loading} empty={empty} emptyLabel="Aucun incident.">
        <ul className="flex flex-col gap-3">
          {items?.map(incident => (
            <IncidentLine key={incident.id} incident={incident} />
          ))}
        </ul>
      </ListState>
    </div>
  );
}

function IncidentLine({ incident }: Readonly<{ incident: SecurityIncident }>) {
  const title = incidentKindLabel(incident.kind);

  return (
    <li>
      <Link
        href={`/admin/incidents/${incident.id}`}
        aria-label={`${title} · ${incident.email ?? "compte inconnu"}`}
        className={`${cardClass} transition hover:bg-black/5 dark:hover:bg-white/5`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 flex-1 truncate font-medium">{title}</span>
          <IncidentStateBadge incident={incident} />
        </div>
        <span className="truncate text-sm">
          {incident.email ?? "Compte inconnu"}
        </span>
        <span className="text-xs text-zinc-500 dark:text-zinc-400">
          {[
            localDateTime(incident.occurredAt),
            incidentIpLabel(incident),
            accountEventPlace(incident),
            deviceLabel(incident.userAgent),
          ].join(" · ")}
        </span>
        <span className="text-xs text-zinc-500 dark:text-zinc-400">
          {incidentActionsLabel(incident)}
        </span>
      </Link>
    </li>
  );
}
