import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  authedClient,
  createTestUser,
  deleteTestUser,
  serviceClient,
  type TestUser,
} from "./client";
import { connectorToken } from "./connector";
import { localSupabaseEnv } from "./env";

// A connector token is a full `authenticated` JWT. Whatever the account may do
// in the app, through Claude it only reads — even an administrator's.

let admin: TestUser;
let clientId: string;
let token: string;

beforeAll(async () => {
  admin = await createTestUser();
  ({ token, clientId } = await connectorToken(admin.accessToken));
});

afterAll(async () => {
  const service = serviceClient();
  await service.auth.admin.oauth.deleteClient(clientId);
  await service.from("roles").delete().like("key", "mcp-ro-%");
  await deleteTestUser(admin.id);
});

describe("MCP — the connector only reads", () => {
  it("lets no client register itself", async () => {
    const { url } = localSupabaseEnv();
    const response = await fetch(`${url}/auth/v1/oauth/clients/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_name: "Claude",
        redirect_uris: ["https://attacker.example/callback"],
      }),
    });

    expect(response.status).toBe(403);
  });

  it("carries the OAuth client, which the app's own token does not", () => {
    const claims = (jwt: string) =>
      JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString());

    expect(claims(token).client_id).toBe(clientId);
    expect(claims(admin.accessToken).client_id).toBeUndefined();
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
      .upload(`mcp-ro-${Date.now()}.txt`, new Blob(["x"]));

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
    const connector = await connectorToken(reader.accessToken);
    const reads = async () =>
      (
        await authedClient(connector.token).rpc("has_permission", {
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
      await service.auth.admin.oauth.deleteClient(connector.clientId);
      await deleteTestUser(reader.id);
    }
  });

  it("starts no role simulation on the account", async () => {
    const { data: role } = await serviceClient()
      .from("roles")
      .select("id")
      .eq("is_admin", false)
      .limit(1)
      .single();

    const { error } = await authedClient(token).rpc("start_role_simulation", {
      p_role_ids: [role?.id as string],
    });

    expect(error?.message).toBe("Le connecteur Claude ne fait que lire");
  });
});
