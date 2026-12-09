import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { verifyToken } from "@/lib/mcp/verify-token";

import {
  createTestUser,
  deleteTestUser,
  serviceClient,
  type TestUser,
} from "./client";
import { connectorToken } from "./connector";
import { localSupabaseEnv, signingKey } from "./env";

// The Claude connector's door. `verifyToken` runs before every tool: a
// Boardmate access token (`bm_at_…`) names the account, and what it lets
// through reads as that account with a 5-minute internal token — the RLS
// policies do the rest.

const request = new Request("http://localhost/api/mcp", { method: "POST" });

let admin: TestUser;
let nobody: TestUser;
let allowed: TestUser;
let roleId: string;
let adminToken: string;
let allowedToken: string;
const clientIds: string[] = [];

async function boardmateToken(user: TestUser): Promise<string> {
  const { token, clientId } = await connectorToken(user.accessToken);
  clientIds.push(clientId);

  return token;
}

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

  [adminToken, allowedToken] = await Promise.all([
    boardmateToken(admin),
    boardmateToken(allowed),
  ]);
});

afterAll(async () => {
  await Promise.all(
    [admin, nobody, allowed].filter(Boolean).map(u => deleteTestUser(u.id)),
  );
  await serviceClient().from("roles").delete().eq("id", roleId);
  await serviceClient().from("mcp_clients").delete().in("id", clientIds);
});

describe("MCP — who the connector lets in", () => {
  it("refuses a request without a token", async () => {
    expect(await verifyToken(request)).toBeUndefined();
  });

  it("refuses a token that is not one", async () => {
    expect(await verifyToken(request, "bm_at_nope")).toBeUndefined();
  });

  it("refuses the app's own Supabase session", async () => {
    expect(await verifyToken(request, admin.accessToken)).toBeUndefined();
    expect(await verifyToken(request, nobody.accessToken)).toBeUndefined();
  });

  it("lets in an account whose role holds mcp.use", async () => {
    const auth = await verifyToken(request, allowedToken);
    const [header, payload] = (auth?.token ?? "")
      .split(".")
      .slice(0, 2)
      .map(part => JSON.parse(Buffer.from(part, "base64url").toString()));

    expect(auth?.clientId).toBe("boardmate");
    expect(auth?.extra).toEqual({ userId: allowed.id });
    expect(header.kid).toBe(JSON.parse(signingKey).kid);
    expect(payload).toMatchObject({ sub: allowed.id, mcp: true });
    expect(auth?.expiresAt).toBe(payload.exp);
    expect(auth?.expiresAt).toBeGreaterThan(Date.now() / 1000);
  });

  it("lets in an administrator, who holds every permission", async () => {
    expect(await verifyToken(request, adminToken)).toBeDefined();
  });

  it("shuts the door as soon as the right is taken away", async () => {
    const service = serviceClient();
    await service.from("user_roles").delete().eq("user_id", allowed.id);

    expect(await verifyToken(request, allowedToken)).toBeUndefined();
  });
});
