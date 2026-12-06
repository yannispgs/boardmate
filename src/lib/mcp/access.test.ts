import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

import type { Database } from "@/lib/supabase/database.types";

import { MCP_PERMISSION, mayUseConnector } from "./access";

function answering(data: unknown, error: unknown = null) {
  const rpc = vi.fn(async () => ({ data, error }));

  return { rpc, client: { rpc } as unknown as SupabaseClient<Database> };
}

describe("mayUseConnector", () => {
  it("asks for the connector's permission", async () => {
    const { rpc, client } = answering(true);

    expect(await mayUseConnector(client)).toBe(true);
    expect(rpc).toHaveBeenCalledWith("has_permission", {
      p_key: MCP_PERMISSION,
    });
  });

  it("reads « no » as no", async () => {
    expect(await mayUseConnector(answering(false).client)).toBe(false);
  });

  it("reads a failed check as no", async () => {
    const { client } = answering(true, { message: "JWT expired" });

    expect(await mayUseConnector(client)).toBe(false);
  });
});
