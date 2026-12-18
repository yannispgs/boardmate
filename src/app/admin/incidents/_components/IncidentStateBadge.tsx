import { incidentStateLabel, type SecurityIncident } from "@/lib/domain";

const badgeClass = "rounded-full px-2 py-0.5 text-xs font-medium";

/** « À traiter » in amber until the owner marks it handled, then « Traité ». */
export function IncidentStateBadge({
  incident,
}: Readonly<{ incident: Pick<SecurityIncident, "handledAt"> }>) {
  return incident.handledAt === null ? (
    <span
      className={`${badgeClass} bg-amber-500/10 text-amber-700 dark:text-amber-300`}
    >
      {incidentStateLabel(incident)}
    </span>
  ) : (
    <span
      className={`${badgeClass} bg-emerald-500/10 text-emerald-700 dark:text-emerald-300`}
    >
      {incidentStateLabel(incident)}
    </span>
  );
}
