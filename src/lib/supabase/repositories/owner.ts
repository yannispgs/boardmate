import type { SupabaseClient } from "@supabase/supabase-js";

import {
  AccountItemNotFoundError,
  type BlockDuration,
  blockUntil,
  type IncidentDetail,
  type OwnerAccount,
  OwnerAccountBlockError,
  OwnIpBlockError,
  type SecurityIncident,
  ServerIpBlockError,
} from "@/lib/domain";
import type { OwnerRepository } from "@/lib/repositories/types";
import type { Database } from "@/lib/supabase/database.types";
import { type AccountEventRow, toAccountEvents } from "./account";
import { toAuditEntry } from "./audit";
import {
  ACCOUNT_ITEM_NOT_FOUND,
  OWN_IP_BLOCK,
  OWNER_ACCOUNT_BLOCK,
  SERVER_IP_BLOCK,
} from "./pg-error-codes";

/**
 * One row of `owner_sessions`, as it really comes. The generated type calls
 * every column non-null, which SQL functions cannot express: the session
 * columns are null on the row of a blocked account with no session left, and
 * a session without a pass has no country nor city.
 */
interface SessionRow {
  session_id: string | null;
  user_id: string;
  email: string;
  created_at: string | null;
  last_active_at: string | null;
  user_agent: string | null;
  ip: string | null;
  ip_verified: boolean | null;
  country: string | null;
  city: string | null;
  banned_until: string | null;
}

/**
 * One `security_incidents` row. The generated type is right but for `ip`
 * (`inet`, which it cannot name): PostgREST sends it as text.
 */
type IncidentRow = Omit<
  Database["public"]["Tables"]["security_incidents"]["Row"],
  "ip"
> & { ip: string | null };

type AuditRow = Database["public"]["Tables"]["audit_log"]["Row"];

/** What `owner_incident` sends (a `jsonb` the generated type calls `Json`). */
interface IncidentDetailRow {
  incident: IncidentRow;
  events: AccountEventRow[];
  audit: AuditRow[];
  account: { email: string; banned_until: string | null } | null;
  ip_blocked: boolean;
  ip_blocked_until: string | null;
}

function toIncident(row: IncidentRow): SecurityIncident {
  return {
    id: row.id,
    // The column has a default and is never written null.
    occurredAt: new Date(row.occurred_at ?? 0),
    kind: row.kind,
    userId: row.user_id,
    email: row.email,
    ip: row.ip,
    country: row.country,
    city: row.city,
    userAgent: row.user_agent,
    actionsTaken: row.actions_taken,
    processedAt: row.processed_at ? new Date(row.processed_at) : null,
    handledAt: row.handled_at ? new Date(row.handled_at) : null,
  };
}

function toIncidentDetail(row: IncidentDetailRow): IncidentDetail {
  return {
    incident: toIncident(row.incident),
    events: toAccountEvents(row.events),
    audit: row.audit.map(toAuditEntry),
    account: row.account
      ? {
          email: row.account.email,
          bannedUntil: row.account.banned_until
            ? new Date(row.account.banned_until)
            : null,
        }
      : null,
    ipBlocked: row.ip_blocked,
    ipBlockedUntil: row.ip_blocked_until
      ? new Date(row.ip_blocked_until)
      : null,
  };
}

/** The `p_until` an RPC takes for a block of `duration` starting now. */
function untilArg(duration: BlockDuration): string {
  const until = blockUntil(duration, new Date());

  return until === "infinity" ? until : until.toISOString();
}

/**
 * Supabase-backed `OwnerRepository` (Administration › Connexions and
 * Incidents). The SQL
 * functions refuse anyone but the owner (`BMOWN`) and the connector token
 * (`BMMCP`); the page is only drawn for the owner, so either surfaces as a
 * plain `Error`.
 */
export function createOwnerRepository(
  supabase: SupabaseClient<Database>,
): OwnerRepository {
  /** Turns a failed call into the error the screen can tell apart. */
  function fail(
    error: { code?: string; message?: string },
    what: string,
  ): never {
    if (error.code === ACCOUNT_ITEM_NOT_FOUND) {
      throw new AccountItemNotFoundError();
    }
    if (error.code === OWNER_ACCOUNT_BLOCK) {
      throw new OwnerAccountBlockError();
    }
    if (error.code === SERVER_IP_BLOCK) {
      throw new ServerIpBlockError();
    }
    if (error.code === OWN_IP_BLOCK) {
      throw new OwnIpBlockError();
    }
    throw new Error(`${what}: ${error.message}`);
  }

  return {
    async accounts() {
      // The real nullability, which the generated type cannot tell.
      const { data, error } = await supabase
        .rpc("owner_sessions")
        .overrideTypes<SessionRow[], { merge: false }>();
      if (error) {
        fail(error, "Lecture des connexions");
      }

      return groupByAccount(data);
    },

    async revokeSession(id) {
      const { error } = await supabase.rpc("owner_revoke_session", {
        p_session_id: id,
      });
      if (error) {
        fail(error, "Déconnexion de la session");
      }
    },

    async revokeAllSessions(userId) {
      const { data, error } = await supabase.rpc("owner_revoke_all_sessions", {
        p_user_id: userId,
      });
      if (error) {
        fail(error, "Déconnexion du compte");
      }

      return data;
    },

    async blockAccount(userId, duration) {
      const { error } = await supabase.rpc("owner_block_account", {
        p_user_id: userId,
        p_until: untilArg(duration),
      });
      if (error) {
        fail(error, "Blocage du compte");
      }
    },

    async unblockAccount(userId) {
      const { error } = await supabase.rpc("owner_unblock_account", {
        p_user_id: userId,
      });
      if (error) {
        fail(error, "Déblocage du compte");
      }
    },

    async incidents() {
      const { data, error } = await supabase
        .rpc("owner_incidents", {})
        .overrideTypes<IncidentRow[], { merge: false }>();
      if (error) {
        fail(error, "Lecture des incidents");
      }

      return data.map(toIncident);
    },

    async incident(id) {
      const { data, error } = await supabase.rpc("owner_incident", {
        p_id: id,
      });
      if (error) {
        fail(error, "Lecture de l'incident");
      }

      // A `jsonb` the function builds itself: its shape is the function's,
      // which the generated `Json` cannot tell.
      return toIncidentDetail(data as unknown as IncidentDetailRow);
    },

    async markIncidentHandled(id) {
      const { error } = await supabase.rpc("owner_mark_incident_handled", {
        p_id: id,
      });
      if (error) {
        fail(error, "Incident marqué traité");
      }
    },

    async blockIp(ip, duration, incidentId) {
      const { error } = await supabase.rpc("owner_block_ip", {
        p_ip: ip,
        p_until: untilArg(duration),
        ...(incidentId === null ? {} : { p_incident_id: incidentId }),
      });
      if (error) {
        fail(error, "Blocage de l'IP");
      }
    },

    async unblockIp(ip) {
      const { error } = await supabase.rpc("owner_unblock_ip", { p_ip: ip });
      if (error) {
        fail(error, "Déblocage de l'IP");
      }
    },
  };
}

/**
 * One account per user, in the order the rows come (by address). A row with
 * no session id stands for a blocked account with no session left.
 */
function groupByAccount(rows: SessionRow[]): OwnerAccount[] {
  const accounts = new Map<string, OwnerAccount>();

  for (const row of rows) {
    let account = accounts.get(row.user_id);
    if (!account) {
      account = {
        userId: row.user_id,
        email: row.email,
        bannedUntil: row.banned_until ? new Date(row.banned_until) : null,
        sessions: [],
      };
      accounts.set(row.user_id, account);
    }

    if (row.session_id && row.created_at) {
      account.sessions.push({
        id: row.session_id,
        createdAt: new Date(row.created_at),
        lastActiveAt: new Date(row.last_active_at ?? row.created_at),
        userAgent: row.user_agent,
        ip: row.ip,
        ipVerified: row.ip_verified === true,
        country: row.country,
        city: row.city,
      });
    }
  }

  return [...accounts.values()];
}
