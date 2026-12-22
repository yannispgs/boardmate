import type { RoleId } from "./ids";

/** A role the signed-in account holds, as « Mon compte » shows it. */
export interface HeldRole {
  id: RoleId;
  label: string;
  description: string | null;
}

/** One signed-in device (an auth session) of the account. */
export interface DeviceSession {
  id: string;
  createdAt: Date;
  lastActiveAt: Date;
  userAgent: string | null;
  /** The session making the call: it can be listed, never revoked from here. */
  current: boolean;
}

/** A Claude connector (MCP) the account has consented to. */
export interface ClaudeConnection {
  /** Refresh-token family: what revoking targets. */
  family: string;
  clientName: string;
  grantedAt: Date;
  lastUsedAt: Date;
}

/** What the account journal records (`account_events.kind`). */
export type AccountEventKind =
  | "login"
  | "email_changed"
  | "session_revoked"
  | "mcp_connected"
  | "mcp_revoked"
  | "account_blocked"
  | "account_unblocked";

/** One entry of the account journal, as « Mon compte » shows it (no IP). */
export interface AccountEvent {
  id: number;
  at: Date;
  kind: AccountEventKind;
  country: string | null;
  city: string | null;
  /** Short device label from the event's user agent (`deviceLabel`). */
  device: string;
  detail: Record<string, unknown>;
}

const EVENT_LABELS: Record<AccountEventKind, string> = {
  login: "Connexion",
  email_changed: "Adresse modifiée",
  session_revoked: "Appareil déconnecté",
  mcp_connected: "Claude connecté",
  mcp_revoked: "Connexion Claude révoquée",
  account_blocked: "Compte bloqué",
  account_unblocked: "Compte débloqué",
};

/**
 * A kind this app knows how to show. The column has no NOT NULL and a later
 * migration may add kinds before the app learns them: such rows are skipped.
 */
export function isAccountEventKind(kind: unknown): kind is AccountEventKind {
  return typeof kind === "string" && Object.hasOwn(EVENT_LABELS, kind);
}

/**
 * The journal line's title, e.g. « Appareil déconnecté par l'administrateur »
 * (a device signed out, or a Claude connection cut off, by the owner).
 */
export function accountEventLabel(
  event: Pick<AccountEvent, "kind" | "detail">,
): string {
  const label = EVENT_LABELS[event.kind];

  return (event.kind === "session_revoked" || event.kind === "mcp_revoked") &&
    event.detail.by === "owner"
    ? `${label} par l'administrateur`
    : label;
}

const REGIONS = new Intl.DisplayNames("fr-FR", { type: "region" });

/** Country name from its ISO code; the code itself when it cannot be named. */
function countryName(code: string): string {
  try {
    /* c8 ignore next -- `of` answers the code itself (fallback "code") rather than undefined */
    return REGIONS.of(code) ?? code;
  } catch {
    // Not a well-formed region code.
    return code;
  }
}

/** Where the event came from: « Ville, Pays », or « Lieu inconnu ». */
export function accountEventPlace(
  event: Pick<AccountEvent, "city" | "country">,
): string {
  const parts = [event.city, event.country && countryName(event.country)];
  const known = parts.filter(Boolean);

  return known.length > 0 ? known.join(", ") : "Lieu inconnu";
}

/** Revoking the session in use would sign the user out of this very page. */
export class CurrentSessionError extends Error {
  constructor() {
    super("Impossible de révoquer la session en cours");
    this.name = "CurrentSessionError";
  }
}

/** The session or connection doesn't exist, or belongs to someone else. */
export class AccountItemNotFoundError extends Error {
  constructor() {
    super("Élément introuvable");
    this.name = "AccountItemNotFoundError";
  }
}
