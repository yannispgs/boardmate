import type { SupabaseClient } from "@supabase/supabase-js";

import {
  AccountItemNotFoundError,
  blockUntil,
  type OwnerAccount,
  OwnerAccountBlockError,
} from "@/lib/domain";
import type { OwnerRepository } from "@/lib/repositories/types";
import type { Database } from "@/lib/supabase/database.types";
import { ACCOUNT_ITEM_NOT_FOUND, OWNER_ACCOUNT_BLOCK } from "./pg-error-codes";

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
 * Supabase-backed `OwnerRepository` (Administration › Connexions). The SQL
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
      const until = blockUntil(duration, new Date());
      const { error } = await supabase.rpc("owner_block_account", {
        p_user_id: userId,
        p_until: until === "infinity" ? until : until.toISOString(),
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
