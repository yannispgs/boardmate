import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { verifyToken } from "@/lib/mcp/verify-token";

import {
  createTestUser,
  deleteTestUser,
  serviceClient,
  type TestUser,
} from "./client";
import { localSupabaseEnv } from "./env";

// The Claude connector's door. `verifyToken` runs before every tool: what it
// lets through is what `/api/mcp` serves, and the RLS policies do the rest.

const request = new Request("http://localhost/api/mcp", { method: "POST" });

let admin: TestUser;
let nobody: TestUser;
let allowed: TestUser;
let roleId: string;

beforeAll(async () => {
  // The token check builds its client from the app's public env, as it does
  // on Vercel — here pointed at the local stack.
  const { url, anonKey } = localSupabaseEnv();
  process.env.NEXT_PUBLIC_SUPABASE_URL = url;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = anonKey;

  [admin, nobody, allowed] = await Promise.all([
    createTestUser(),
    createTestUser({ admin: false }),
    createTestUser({ admin: false }),
  ]);

  const service = serviceClient();
  const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const { data: role } = await service
    .from("roles")
    .insert({ key: `mcp-${suffix}`, label: `Connecteur ${suffix}` })
    .select("*")
    .single();
  roleId = role?.id as string;

  await service
    .from("role_permissions")
    .insert({ role_id: roleId, permission_key: "mcp.use" });
  await service
    .from("user_roles")
    .insert({ user_id: allowed.id, role_id: roleId });
});

afterAll(async () => {
  await Promise.all(
    [admin, nobody, allowed].filter(Boolean).map(u => deleteTestUser(u.id)),
  );
  await serviceClient().from("roles").delete().eq("id", roleId);
});

describe("MCP — who the connector lets in", () => {
  it("refuses a request without a token", async () => {
    expect(await verifyToken(request)).toBeUndefined();
  });

  it("refuses a token that is not one", async () => {
    expect(await verifyToken(request, "not-a-jwt")).toBeUndefined();
  });

  it("refuses a signed-in account that does not hold mcp.use", async () => {
    expect(await verifyToken(request, nobody.accessToken)).toBeUndefined();
  });

  it("lets in an account whose role holds mcp.use", async () => {
    const auth = await verifyToken(request, allowed.accessToken);

    expect(auth?.token).toBe(allowed.accessToken);
    expect(auth?.extra).toEqual({ userId: allowed.id });
    expect(auth?.expiresAt).toBeGreaterThan(Date.now() / 1000);
  });

  it("lets in an administrator, who holds every permission", async () => {
    expect(await verifyToken(request, admin.accessToken)).toBeDefined();
  });

  it("shuts the door as soon as the right is taken away", async () => {
    const service = serviceClient();
    await service.from("user_roles").delete().eq("user_id", allowed.id);

    expect(await verifyToken(request, allowed.accessToken)).toBeUndefined();
  });
});
