import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import type { RoleId } from "@/lib/domain";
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
 * just before a given call goes out.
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

/**
 * Deposits a login pass for `email`, as Boardmate's server does just before
 * each call that opens a session: without one, the `login_gate` hook refuses
 * the session. Call it right before each sign-in (a pass is single-use and
 * lives 60 s).
 */
export async function depositLoginPass(email: string): Promise<void> {
  await passOfKind(email, "test", "127.0.0.1");
}

/** The app's own call once an address change's first code is verified. */
export async function retireCurrentAddressCode(email: string): Promise<void> {
  const { error } = await anonClient().rpc("retire_current_address_code", {
    p_secret: "local-login-pass-secret",
    p_email: email,
  });
  if (error) {
    throw error;
  }
}

/**
 * A pass of kind `via` from `ip`, as the app's server deposits it: an address
 * change's names the new address and the send of codes, the current one's code
 * being retired first.
 */
export async function passOfKind(
  email: string,
  via: "otp" | "link" | "email_change" | "test",
  ip: string,
  change?: { newEmail: string; sentAt: string },
): Promise<void> {
  if (via === "email_change") {
    await retireCurrentAddressCode(email);
  }
  const { data, error } = await anonClient().rpc("issue_login_pass", {
    p_secret: "local-login-pass-secret",
    p_via: via,
    p_email: email,
    p_auth_code: null as unknown as string,
    p_ip: ip,
    p_country: "FR",
    p_city: null as unknown as string,
    p_user_agent: "vitest",
    p_new_email: change?.newEmail,
    p_change_sent_at: change?.sentAt,
  });
  if (error || data !== "ok") {
    throw error ?? new Error(`issue_login_pass answered ${data}`);
  }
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

  await depositLoginPass(email);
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

/**
 * A throwaway role holding exactly the listed permissions, worn by nobody.
 * Returns a `dispose` so each test drops what it created — the grid is global
 * state, and a leftover role would answer for the next test.
 */
export async function roleWith(keys: string[]) {
  const service = serviceClient();
  const suffix = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
  const { data: role } = await service
    .from("roles")
    .insert({ key: `spec-${suffix}`, label: `Rôle ${suffix}` })
    .select("*")
    .single();
  const id = role?.id as RoleId;

  await service
    .from("role_permissions")
    .insert(keys.map(key => ({ role_id: id, permission_key: key })));

  return {
    id,
    key: role?.key as string,
    label: role?.label as string,
    async dispose() {
      await service.from("roles").delete().eq("id", id);
    },
  };
}

/**
 * An account holding exactly the listed permissions and nothing else, through a
 * {@link roleWith} of its own.
 */
export async function userWith(keys: string[]) {
  const user = await createTestUser({ admin: false });
  const role = await roleWith(keys);

  await serviceClient()
    .from("user_roles")
    .insert({ user_id: user.id, role_id: role.id });

  return {
    user,
    role,
    db: authedClient(user.accessToken),
    async dispose() {
      await deleteTestUser(user.id);
      await role.dispose();
    },
  };
}

/**
 * Gives `userId` a live Claude connection — one token family, an access and a
 * refresh token — written straight into the store. Returns the family and the
 * client it belongs to; deleting the client (or the user) deletes the tokens.
 */
export async function insertMcpConnection(
  userId: string,
): Promise<{ family: string; clientId: string }> {
  const { data: clientId, error } = await anonClient().rpc(
    "mcp_register_client_gated",
    {
      p_secret: "local-login-pass-secret",
      p_name: "Claude (test)",
      p_redirect_uris: ["https://claude.ai/api/mcp/auth_callback"],
    },
  );
  if (error || !clientId) {
    throw error ?? new Error("mcp_register_client_gated returned no id");
  }
  const family = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + 3_600_000).toISOString();
  const { error: insertError } = await serviceClient()
    .from("mcp_tokens")
    .insert(
      (["access", "refresh"] as const).map(kind => ({
        hash: crypto.randomUUID(),
        kind,
        family,
        client_id: clientId,
        user_id: userId,
        expires_at: expiresAt,
      })),
    );
  if (insertError) {
    throw insertError;
  }

  return { family, clientId };
}
