import type { SupabaseClient } from "@supabase/supabase-js";

import {
  type AccountEvent,
  AccountItemNotFoundError,
  CurrentSessionError,
  isAccountEventKind,
  type RoleId,
} from "@/lib/domain";
import { deviceLabel } from "@/lib/domain/device-label";
import type { AccountRepository } from "@/lib/repositories/types";
import type { Database } from "@/lib/supabase/database.types";
import { ACCOUNT_ITEM_NOT_FOUND, CURRENT_SESSION } from "./pg-error-codes";

/**
 * Supabase-backed `AccountRepository`. The SQL functions only ever see the
 * caller's own rows, so nothing here filters by user. Under the connector
 * token they raise `BMMCP`; the page never runs that way, so it surfaces as a
 * plain `Error` like any other failure.
 */
export function createAccountRepository(
  supabase: SupabaseClient<Database>,
): AccountRepository {
  return {
    async heldRoles() {
      const { data, error } = await supabase.rpc("my_roles");
      if (error) {
        throw new Error(`Lecture de vos rôles: ${error.message}`);
      }

      return data.map(row => ({
        id: row.id as RoleId,
        label: row.label,
        description: row.description,
      }));
    },

    async sessions() {
      const { data, error } = await supabase.rpc("my_sessions");
      if (error) {
        throw new Error(`Lecture de vos sessions: ${error.message}`);
      }

      return data.map(row => ({
        id: row.id,
        createdAt: new Date(row.created_at),
        lastActiveAt: new Date(row.last_active_at),
        userAgent: row.user_agent,
        current: row.current,
      }));
    },

    async revokeSession(id) {
      const { error } = await supabase.rpc("revoke_my_session", {
        p_session: id,
      });
      if (error?.code === CURRENT_SESSION) {
        throw new CurrentSessionError();
      }
      if (error?.code === ACCOUNT_ITEM_NOT_FOUND) {
        throw new AccountItemNotFoundError();
      }
      if (error) {
        throw new Error(`Révocation de la session: ${error.message}`);
      }
    },

    async signOutOthers() {
      // Not GoTrue's `signOut({ scope: "others" })`: the SQL function also
      // writes each signed-out device to the journal.
      const { error } = await supabase.rpc("revoke_my_other_sessions");
      if (error) {
        throw new Error(`Déconnexion des autres appareils: ${error.message}`);
      }
    },

    async claudeConnections() {
      const { data, error } = await supabase.rpc("my_mcp_connections");
      if (error) {
        throw new Error(`Lecture de vos connexions Claude: ${error.message}`);
      }

      return data.map(row => ({
        family: row.family,
        clientName: row.client_name,
        grantedAt: new Date(row.granted_at),
        lastUsedAt: new Date(row.last_used_at),
      }));
    },

    async revokeClaudeConnection(family) {
      const { error } = await supabase.rpc("revoke_my_mcp_connection", {
        p_family: family,
      });
      if (error?.code === ACCOUNT_ITEM_NOT_FOUND) {
        throw new AccountItemNotFoundError();
      }
      if (error) {
        throw new Error(`Révocation de la connexion: ${error.message}`);
      }
    },

    async listMyEvents() {
      const { data, error } = await supabase.rpc("my_account_events");
      if (error) {
        throw new Error(`Lecture de ton journal: ${error.message}`);
      }

      return toAccountEvents(data);
    },
  };
}

/** A journal row as `my_account_events` and `owner_incident` send it. */
export interface AccountEventRow {
  id: number;
  occurred_at: string;
  kind: string | null;
  country: string | null;
  city: string | null;
  user_agent: string | null;
  detail: unknown;
}

/** The journal rows as events. A kind the app does not know (or none) has no
 * label to show: skipped. */
export function toAccountEvents(rows: AccountEventRow[]): AccountEvent[] {
  return rows.flatMap((row): AccountEvent[] =>
    isAccountEventKind(row.kind)
      ? [
          {
            id: row.id,
            at: new Date(row.occurred_at),
            kind: row.kind,
            country: row.country,
            city: row.city,
            device: deviceLabel(row.user_agent),
            detail: row.detail as Record<string, unknown>,
          },
        ]
      : [],
  );
}
