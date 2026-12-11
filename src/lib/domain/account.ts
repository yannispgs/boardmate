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
