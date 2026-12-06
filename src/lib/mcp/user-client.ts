import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { requirePublicEnv } from "@/lib/env";
import type { Database } from "@/lib/supabase/database.types";

/**
 * A Supabase client acting as the account behind an OAuth access token — the
 * one the Claude connector sends. Same public key as the app, so the RLS
 * policies decide what it reads, exactly as they do for the account's phone.
 * No session is kept: the token is the request's, not this server's.
 */
export function userClient(accessToken: string): SupabaseClient<Database> {
  const { supabaseUrl, supabaseAnonKey } = requirePublicEnv();

  return createClient<Database>(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
