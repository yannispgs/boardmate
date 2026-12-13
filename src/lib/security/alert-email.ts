import { deviceLabel } from "@/lib/domain/device-label";

export const INCIDENT_KINDS = [
  "out_of_app_login",
  "blocked_ip_login",
  "foreign_login",
  "internal_refusal",
] as const;

export type IncidentKind = (typeof INCIDENT_KINDS)[number];

/** What the alert says of an incident (`public.incident_for_notification`). */
export interface AlertIncident {
  id: number;
  kind: IncidentKind;
  occurredAt: string;
  /** The account aimed at — or the address tried, when no account has it. */
  email: string | null;
  ip: string | null;
  country: string | null;
  city: string | null;
  userAgent: string | null;
  /** What `process_security_incidents` did (`actions_taken`). */
  actionsTaken: string[];
}

export interface AlertEmail {
  subject: string;
  text: string;
  html: string;
}

const SUBJECTS: Record<IncidentKind, string> = {
  out_of_app_login: "Boardmate — connexion hors de l'appli bloquée",
  blocked_ip_login: "Boardmate — tentative depuis une IP bloquée",
  foreign_login: "Boardmate — connexion depuis l'étranger",
  internal_refusal: "Boardmate — connexion refusée par erreur",
};

const ACTIONS: Record<string, string> = {
  account_blocked: "compte bloqué jusqu'au déblocage",
  sessions_closed: "sessions fermées",
  ip_blocked: "IP bloquée",
};

const PARIS_DATE = new Intl.DateTimeFormat("fr-FR", {
  dateStyle: "long",
  timeStyle: "short",
  timeZone: "Europe/Paris",
});

/**
 * Where the incident pages live. Required: an alert is only worth sending
 * with the link that lets the owner act on it, so a missing setting fails the
 * notification (a 500, which pg_net records) rather than mailing a dead end.
 */
function siteUrl(): string {
  const url = process.env.NEXT_PUBLIC_SITE_URL;
  if (!url) {
    throw new Error(
      "Missing NEXT_PUBLIC_SITE_URL: the alert e-mail cannot link to the " +
        "incident. Set it to the app's public address.",
    );
  }

  return url.replace(/\/+$/, "");
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * The alert e-mail sent to the owner for one incident: what happened, to
 * which account, from where, and what was done — with a link to its page.
 * The address and browser are whatever the intruder sent: escaped in HTML.
 */
export function alertEmail(incident: AlertIncident): AlertEmail {
  const link = `${siteUrl()}/admin/incidents/${incident.id}`;
  const actions = incident.actionsTaken.map(
    action => ACTIONS[action] ?? action,
  );
  const device = incident.userAgent
    ? `${deviceLabel(incident.userAgent)} (${incident.userAgent})`
    : deviceLabel(null);

  const lines: Array<[string, string]> = [
    ["Date", PARIS_DATE.format(new Date(incident.occurredAt))],
    ["Compte visé", incident.email ?? "inconnu"],
    ["IP", incident.ip ?? "IP inconnue"],
    ...(incident.country
      ? [["Pays", incident.country] as [string, string]]
      : []),
    ...(incident.city ? [["Ville", incident.city] as [string, string]] : []),
    ["Appareil", device],
    [
      "Actions prises",
      actions.length > 0 ? actions.join(", ") : "aucune, alerte seule",
    ],
  ];

  const subject = SUBJECTS[incident.kind];
  const text = [
    subject,
    "",
    ...lines.map(([label, value]) => `${label} : ${value}`),
    "",
    `Voir l'incident : ${link}`,
    "",
  ].join("\n");
  const html = [
    `<p><strong>${escapeHtml(subject)}</strong></p>`,
    "<ul>",
    ...lines.map(
      ([label, value]) =>
        `<li>${escapeHtml(label)} : ${escapeHtml(value)}</li>`,
    ),
    "</ul>",
    `<p><a href="${escapeHtml(link)}">Voir l'incident</a></p>`,
  ].join("\n");

  return { subject, text, html };
}
