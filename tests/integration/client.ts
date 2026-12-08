import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/database.types";
import { localSupabaseEnv } from "./env";

const noPersist = {
  auth: { persistSession: false, autoRefreshToken: false },
} as const;

/** Anonymous client (Postgres role `anon`) — unauthenticated, public anon key. */
export function anonClient(): SupabaseClient<Database> {
  const { url, anonKey } = localSupabaseEnv();
  return createClient<Database>(url, anonKey, noPersist);
}

/**
 * Service-role client — **BYPASSES RLS**. Use only for test setup/teardown
 * (seeding/cleanup); never as the subject of an access-control assertion.
 */
export function serviceClient(): SupabaseClient<Database> {
  const { url, serviceRoleKey } = localSupabaseEnv();
  return createClient<Database>(url, serviceRoleKey, noPersist);
}

/**
 * Client carrying a user's access token (Postgres role `authenticated`). Pass
 * `fetch` to stand between it and the real base — to make something happen
 * just before a given call goes out, or to lose that call on the way.
 */
export function authedClient(
  accessToken: string,
  fetch?: typeof globalThis.fetch,
): SupabaseClient<Database> {
  const { url, anonKey } = localSupabaseEnv();
  return createClient<Database>(url, anonKey, {
    ...noPersist,
    global: {
      headers: { Authorization: `Bearer ${accessToken}` },
      ...(fetch ? { fetch } : {}),
    },
  });
}

export interface TestUser {
  id: string;
  email: string;
  accessToken: string;
}

export interface CreateTestUserOptions {
  /**
   * Give the account the seeded administrator role. On by default: since RBAC
   * landed, a bare account holds **nothing**, and a suite asserting that
   * authenticated CRUD works needs a subject allowed to do it. Pass `false` to
   * get the other axis — signed in, and still refused.
   */
  admin?: boolean;
}

/**
 * Mints a real authenticated session entirely server-side (no inbox needed):
 * admin-creates a confirmed user, then signs in to obtain an access token.
 */
export async function createTestUser({
  admin: asAdmin = true,
}: CreateTestUserOptions = {}): Promise<TestUser> {
  const admin = serviceClient();
  // This address only has to be unique within a test run, never unguessable —
  // the password on the next line is a fixed literal anyway.
  const email = `test_${Date.now()}_${Math.random().toString(36).slice(2)}@example.com`; // NOSONAR
  const password = "test-password-123456";

  const { data: created, error: createErr } = await admin.auth.admin.createUser(
    { email, password, email_confirm: true },
  );
  if (createErr || !created.user) {
    throw createErr ?? new Error("admin.createUser returned no user");
  }

  if (asAdmin) {
    const { data: role } = await admin
      .from("roles")
      .select("id")
      .eq("key", "admin")
      .single();

    const { error: grantErr } = await admin
      .from("user_roles")
      .insert({ user_id: created.user.id, role_id: role?.id as string });
    if (grantErr) {
      throw grantErr;
    }
  }

  const { data: signIn, error: signInErr } =
    await anonClient().auth.signInWithPassword({ email, password });
  if (signInErr || !signIn.session) {
    throw signInErr ?? new Error("signInWithPassword returned no session");
  }

  return {
    id: created.user.id,
    email,
    accessToken: signIn.session.access_token,
  };
}

/** Removes a test user created with {@link createTestUser}. */
export async function deleteTestUser(id: string): Promise<void> {
  await serviceClient().auth.admin.deleteUser(id);
}
