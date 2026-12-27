import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { signInternalToken } from "@/lib/mcp/internal-token";

import {
  authedClient,
  createTestUser,
  deleteTestUser,
  serviceClient,
  type TestUser,
} from "./client";
import { connectorToken } from "./connector";
import { localSupabaseEnv } from "./env";

// `/api/mcp` reads as the account through a 5-minute internal token: a full
// `authenticated` JWT, marked `mcp`. Whatever the account may do in the app,
// through Claude it only reads — even an administrator's.

let admin: TestUser;
let token: string;

function claims(jwt: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString());
}

async function nonAdminRoleId(): Promise<string> {
  const { data: role } = await serviceClient()
    .from("roles")
    .select("id")
    .eq("is_admin", false)
    .limit(1)
    .single();

  return role?.id as string;
}

beforeAll(async () => {
  admin = await createTestUser();
  token = signInternalToken(admin.id);
});

afterAll(async () => {
  await serviceClient().from("roles").delete().like("key", "mcp-ro-%");
  await deleteTestUser(admin.id);
});

describe("MCP — the connector only reads", () => {
  it("marks the internal token, which the app's own token is not", () => {
    expect(claims(token).mcp).toBe(true);
    expect(claims(admin.accessToken).mcp).toBeUndefined();
  });

  it("a Boardmate token opens neither the database nor the Auth API", async () => {
    const { url, anonKey } = localSupabaseEnv();
    const boardmate = await connectorToken(admin.accessToken);
    const headers = {
      apikey: anonKey,
      Authorization: `Bearer ${boardmate.token}`,
      "Content-Type": "application/json",
    };

    try {
      expect(boardmate.token).toMatch(/^bm_at_/);

      const rest = await fetch(`${url}/rest/v1/boardgames?select=id`, {
        headers,
      });
      expect(rest.status).toBe(401);

      const auth = await fetch(`${url}/auth/v1/user`, {
        method: "PUT",
        headers,
        body: JSON.stringify({ password: "mcp-ro-takeover-123" }),
      });
      expect([401, 403]).toContain(auth.status);
    } finally {
      await serviceClient()
        .from("mcp_clients")
        .delete()
        .eq("id", boardmate.clientId);
    }
  });

  it("reads what the account reads", async () => {
    const { data, error } = await authedClient(token)
      .from("boardgames")
      .select("id")
      .limit(1);

    expect(error).toBeNull();
    expect(data).toHaveLength(1);
  });

  it("holds the read permissions only", async () => {
    const connector = authedClient(token);
    const app = authedClient(admin.accessToken);
    const ask = async (
      client: typeof app,
      key: string,
    ): Promise<boolean | null> =>
      (await client.rpc("has_permission", { p_key: key })).data;

    expect(await ask(connector, "mcp.use")).toBe(true);
    expect(await ask(connector, "roles.read")).toBe(true);
    expect(await ask(connector, "roles.create")).toBe(false);
    expect(await ask(app, "roles.create")).toBe(true);
  });

  it("writes nothing through the tables", async () => {
    const key = `mcp-ro-${Date.now().toString(36)}`;
    const { error } = await authedClient(token)
      .from("roles")
      .insert({ key, label: key });

    expect(error?.code).toBe("42501");

    // The same administrator, through the app, still can.
    const { error: appError } = await authedClient(admin.accessToken)
      .from("roles")
      .insert({ key: `${key}-app`, label: `${key}-app` });
    expect(appError).toBeNull();
  });

  it("uploads no logo", async () => {
    const { error } = await authedClient(token)
      .storage.from("logos")
      .upload(
        `mcp-ro-${Date.now()}.png`,
        new Blob(["x"], { type: "image/png" }),
      );

    expect(error?.message).toContain("row-level security");
  });

  it("stops at the database too once the right is gone", async () => {
    const reader = await createTestUser({ admin: false });
    const service = serviceClient();
    const { data: role } = await service
      .from("roles")
      .insert({ key: `mcp-ro-${Date.now().toString(36)}`, label: "Lecteur" })
      .select("id")
      .single();
    await service.from("role_permissions").insert([
      { role_id: role?.id as string, permission_key: "mcp.use" },
      { role_id: role?.id as string, permission_key: "roles.read" },
    ]);
    await service
      .from("user_roles")
      .insert({ user_id: reader.id, role_id: role?.id as string });
    const reads = async () =>
      (
        await authedClient(signInternalToken(reader.id)).rpc("has_permission", {
          p_key: "roles.read",
        })
      ).data;

    try {
      expect(await reads()).toBe(true);

      await service
        .from("role_permissions")
        .delete()
        .eq("role_id", role?.id as string)
        .eq("permission_key", "mcp.use");

      expect(await reads()).toBe(false);
      // Through the app, the account keeps what its role still grants.
      expect(
        (
          await authedClient(reader.accessToken).rpc("has_permission", {
            p_key: "roles.read",
          })
        ).data,
      ).toBe(true);
    } finally {
      await deleteTestUser(reader.id);
    }
  });

  it("starts no role simulation on the account", async () => {
    const { error } = await authedClient(token).rpc("start_role_simulation", {
      p_role_ids: [await nonAdminRoleId()],
    });

    expect(error?.message).toBe("Le connecteur Claude ne fait que lire");
  });

  it("stops starting and stopping a role simulation", async () => {
    const app = authedClient(admin.accessToken);
    // The administrator previews a role through the app; Claude may not cut
    // it short.
    const { error: started } = await app.rpc("start_role_simulation", {
      p_role_ids: [await nonAdminRoleId()],
    });
    expect(started).toBeNull();

    try {
      const { error } = await authedClient(token).rpc("stop_role_simulation");

      expect(error?.message).toBe("Le connecteur Claude ne fait que lire");
    } finally {
      await app.rpc("stop_role_simulation");
    }
  });
});
