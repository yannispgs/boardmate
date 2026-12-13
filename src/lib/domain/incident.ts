import type { AccountEvent } from "./account";
import type { AuditEntry } from "./audit";

/** What the login gate records (`security_incidents.kind`). */
export type SecurityIncidentKind =
  | "out_of_app_login"
  | "blocked_ip_login"
  | "foreign_login"
  | "internal_refusal";

/** One security incident, as Administration › Incidents shows it. */
export interface SecurityIncident {
  id: number;
  occurredAt: Date;
  /** A `SecurityIncidentKind`, or one a later migration added. */
  kind: string | null;
  /** The account it targets; none for an address no account has. */
  userId: string | null;
  email: string | null;
  ip: string | null;
  country: string | null;
  city: string | null;
  userAgent: string | null;
  /** What the deferred reaction did (`account_blocked`, …). */
  actionsTaken: string[];
  /** When the deferred reaction ran; null until then (about a minute). */
  processedAt: Date | null;
  /** When the owner marked it handled. */
  handledAt: Date | null;
}

/** An incident with what lets the owner judge it (`owner_incident`). */
export interface IncidentDetail {
  incident: SecurityIncident;
  /** The account's journal from 24 h before to 24 h after, newest first. */
  events: AccountEvent[];
  /** The account's own changes over the same span, newest first. */
  audit: AuditEntry[];
  /** The account as it is now; null when the incident names none. */
  account: { email: string; bannedUntil: Date | null } | null;
  /** The incident's IP is blocked right now. */
  ipBlocked: boolean;
}

const KIND_LABELS: Record<SecurityIncidentKind, string> = {
  out_of_app_login: "Connexion hors de l'appli",
  blocked_ip_login: "Tentative depuis une IP bloquée",
  foreign_login: "Connexion depuis l'étranger",
  internal_refusal: "Refus interne",
};

/** The incident's type in words; an unknown one shows as it is. */
export function incidentKindLabel(kind: string | null): string {
  if (kind === null) {
    return "Incident";
  }

  return Object.hasOwn(KIND_LABELS, kind)
    ? KIND_LABELS[kind as SecurityIncidentKind]
    : kind;
}

const ACTION_LABELS: Record<string, string> = {
  account_blocked: "compte bloqué",
  sessions_closed: "sessions fermées",
  ip_blocked: "IP bloquée",
};

/** What the automatic reaction did, e.g. « Compte bloqué, IP bloquée ». */
export function incidentActionsLabel(
  incident: Pick<SecurityIncident, "actionsTaken" | "processedAt">,
): string {
  if (incident.processedAt === null) {
    return "Réaction en attente";
  }
  if (incident.actionsTaken.length === 0) {
    return "Aucune action automatique";
  }

  const text = incident.actionsTaken
    .map(action => ACTION_LABELS[action] ?? action)
    .join(", ");

  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** « À traiter » until the owner marks it handled. */
export function incidentStateLabel(
  incident: Pick<SecurityIncident, "handledAt">,
): "À traiter" | "Traité" {
  return incident.handledAt === null ? "À traiter" : "Traité";
}

/** The IP is one of Boardmate's own servers' (`BMSRV`): never blocked. */
export class ServerIpBlockError extends Error {
  constructor() {
    super("L'IP d'un serveur de Boardmate ne peut pas être bloquée");
    this.name = "ServerIpBlockError";
  }
}

/** What to tell the owner when blocking an IP fails. */
export function ipBlockFailureMessage(error: unknown): string {
  return error instanceof ServerIpBlockError
    ? "C'est l'IP du serveur de Boardmate : elle ne peut pas être bloquée."
    : "Impossible de bloquer cette IP.";
}
