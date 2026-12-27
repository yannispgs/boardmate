import { createHash, randomBytes } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  anonClient,
  authedClient,
  createTestUser,
  deleteTestUser,
  serviceClient,
  type TestUser,
} from "./client";
import { localSql, localSqlAside } from "./db";

// Boardmate's own OAuth store for the Claude connector: clients, single-use
// codes, rotating tokens — all behind security definer functions, hashed at rest.

const CALLBACK = "https://claude.ai/api/mcp/auth_callback";

function pkce(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");

  return { verifier, challenge };
}

let admin: TestUser;
let nobody: TestUser;
let clientId: string;
const clientIds: string[] = [];

async function register(redirectUris: string[], name = "Claude") {
  const result = await anonClient().rpc("mcp_register_client_gated", {
    p_secret: "local-login-pass-secret",
    p_name: name,
    p_redirect_uris: redirectUris,
  });
  if (result.data) {
    clientIds.push(result.data);
  }

  return result;
}

async function issueCode(challenge: string, user = admin) {
  return authedClient(user.accessToken).rpc("mcp_issue_code", {
    p_client_id: clientId,
    p_redirect_uri: CALLBACK,
    p_code_challenge: challenge,
  });
}

function exchange(
  code: string,
  verifier: string,
  id = clientId,
  uri = CALLBACK,
) {
  return anonClient().rpc("mcp_exchange_code", {
    p_code: code,
    p_verifier: verifier,
    p_client_id: id,
    p_redirect_uri: uri,
  });
}

async function tokens() {
  const { verifier, challenge } = pkce();
  const { data: code } = await issueCode(challenge);
  const { data, error } = await exchange(code as string, verifier);
  if (error || !data?.[0]) {
    throw error ?? new Error("no tokens");
  }

  return data[0];
}

beforeAll(async () => {
  // Left behind by a run killed midway.
  localSql("delete from public.mcp_clients where name like 'approving-%'");
  [admin, nobody] = await Promise.all([
    createTestUser(),
    createTestUser({ admin: false }),
  ]);
  const { data, error } = await register([CALLBACK]);
  if (error || !data) {
    throw error ?? new Error("no client");
  }
  clientId = data;
});

afterAll(async () => {
  await Promise.all(
    [admin, nobody].filter(Boolean).map(u => deleteTestUser(u.id)),
  );
  if (clientIds.length > 0) {
    await serviceClient().from("mcp_clients").delete().in("id", clientIds);
  }
});

describe("MCP — OAuth store", () => {
  it("registers a client and refuses bad metadata", async () => {
    const bad = [
      [["ftp://x"]],
      [["http://evil.com/cb"]],
      [["https://x/cb#f"]],
      [Array.from({ length: 6 }, (_, i) => `https://x/cb${i}`)],
      [[CALLBACK], ""],
    ] as const;
    for (const [uris, name] of bad) {
      const { error } = await register([...uris], name);

      expect(error?.message).toContain("invalid_client_metadata");
    }

    const { data, error } = await register([
      CALLBACK,
      "http://localhost:8765/callback",
    ]);

    expect(error).toBeNull();
    expect(data).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("makes room in a full store from clients nobody approved", () => {
    // In a transaction rolled back: the other suites never see a full store.
    // The oldest client is approved (a code), so the next one goes.
    const survivors = localSql(`
      begin;
      insert into public.mcp_clients (name, redirect_uris, created_at)
      select 'flood-' || i, array['${CALLBACK}'], timestamptz '2000-01-01' + i * interval '1 minute'
      from generate_series(1, 1000) as i;
      insert into public.mcp_codes (hash, client_id, user_id, redirect_uri, code_challenge, expires_at)
      select 'flood', id, '${admin.id}', '${CALLBACK}', 'x', now()
      from public.mcp_clients where name = 'flood-1';
      do $$ begin
        perform public.mcp_register_client('newcomer', array['${CALLBACK}']);
      end $$;
      select string_agg(name, ',' order by created_at)
      from public.mcp_clients
      where name in ('flood-1', 'flood-2', 'flood-3', 'newcomer');
      rollback;
    `);

    expect(survivors).toBe("flood-1,flood-3,newcomer");
  });

  it("never evicts a client whose approval is being written", async () => {
    // Two sessions, so the full store is really written; the other suites'
    // registrations then make room for themselves among these rows.
    const names = "('approving-1', 'approving-2', 'approving-new')";
    try {
      localSql(`
        insert into public.mcp_clients (name, redirect_uris, created_at)
        select 'approving-' || i, array['${CALLBACK}'], timestamptz '1990-01-01' + i * interval '1 minute'
        from generate_series(1, 1000) as i;
      `);
      const approval = localSqlAside(`
        begin;
        insert into public.mcp_codes (hash, client_id, user_id, redirect_uri, code_challenge, expires_at)
        select 'approving', id, '${admin.id}', '${CALLBACK}', 'x', now() + interval '1 minute'
        from public.mcp_clients where name = 'approving-1';
        select pg_sleep(3) /* approving */;
        commit;
      `);
      await expect
        .poll(
          () =>
            localSql(`select count(*) from pg_stat_activity
            where wait_event = 'PgSleep' and query like '%/* approving */%'`),
          { timeout: 10_000 },
        )
        .toBe("1");

      // Waiting for the approval would hold every other registration back.
      localSql(`set lock_timeout = '500ms';
        select public.mcp_register_client('approving-new', array['${CALLBACK}'])`);
      await approval;

      expect(
        localSql(`select string_agg(name, ',' order by name)
          from public.mcp_clients where name in ${names}`),
      ).toBe("approving-1,approving-new");
    } finally {
      localSql("delete from public.mcp_clients where name like 'approving-%'");
    }
  });

  it("evicts no client registered within the hour", () => {
    // Somebody may be reading its consent page. The delete drops what an
    // interrupted run may have left, which could be evicted instead.
    const registerInYoungStore = () =>
      localSql(`
        begin;
        insert into public.mcp_clients (name, redirect_uris, created_at)
        select 'flood-' || i, array['${CALLBACK}'], now() - interval '59 minutes'
        from generate_series(1, 1000) as i;
        delete from public.mcp_clients where created_at < now() - interval '59 minutes';
        select public.mcp_register_client('newcomer', array['${CALLBACK}']);
        rollback;
      `);

    expect(registerInYoungStore).toThrow(/too_many_clients/);
  });

  it("registers for the server only", async () => {
    for (const secret of ["", "wrong", null as unknown as string]) {
      const { data, error } = await anonClient().rpc(
        "mcp_register_client_gated",
        { p_secret: secret, p_name: "Claude", p_redirect_uris: [CALLBACK] },
      );

      expect(error?.code).toBe("42501");
      expect(data).toBeNull();
    }
  });

  it("cannot be registered with past the server", async () => {
    for (const db of [anonClient(), authedClient(admin.accessToken)]) {
      const { data, error } = await db.rpc("mcp_register_client", {
        p_name: "Claude",
        p_redirect_uris: [CALLBACK],
      });

      expect(error?.code).toBe("42501");
      expect(data).toBeNull();
    }
  });

  it("refuses a client once every one in a full store was approved", () => {
    const register = () =>
      localSql(`
        begin;
        insert into public.mcp_clients (name, redirect_uris)
        select 'flood-' || i, array['${CALLBACK}']
        from generate_series(1, 1000) as i;
        insert into public.mcp_codes (hash, client_id, user_id, redirect_uri, code_challenge, expires_at)
        select 'flood-' || id, id, '${admin.id}', '${CALLBACK}', 'x', now()
        from public.mcp_clients;
        select public.mcp_register_client('newcomer', array['${CALLBACK}']);
        rollback;
      `);

    expect(register).toThrow(/too_many_clients/);
  });

  it("finds a client only with one of its own redirect URIs", async () => {
    const own = await anonClient().rpc("mcp_client", {
      p_client_id: clientId,
      p_redirect_uri: CALLBACK,
    });

    expect(own.data).toEqual([{ name: "Claude" }]);

    const other = await anonClient().rpc("mcp_client", {
      p_client_id: clientId,
      p_redirect_uri: `${CALLBACK}/x`,
    });

    expect(other.data).toEqual([]);
  });

  it("issues a code only to an account holding mcp.use", async () => {
    const { challenge } = pkce();
    const refused = await issueCode(challenge, nobody);

    expect(refused.error?.message).toContain("access_denied");

    const issued = await issueCode(challenge);

    expect(issued.data).toMatch(/^bm_code_/);
  });

  it("trades a code once, with the right verifier", async () => {
    const { verifier, challenge } = pkce();
    const { data: code } = await issueCode(challenge);
    const wrong = await exchange(code as string, pkce().verifier);

    expect(wrong.error?.message).toContain("invalid_grant");

    const { data, error } = await exchange(code as string, verifier);

    expect(error).toBeNull();
    expect(data?.[0].access_token).toMatch(/^bm_at_/);
    expect(data?.[0].refresh_token).toMatch(/^bm_rt_/);
    expect(data?.[0].expires_in).toBe(3600);

    const again = await exchange(code as string, verifier);

    expect(again.error?.message).toContain("invalid_grant");
  });

  it("lets only one of two simultaneous trades through", async () => {
    const { verifier, challenge } = pkce();
    const { data: code } = await issueCode(challenge);
    const results = await Promise.all([
      exchange(code as string, verifier),
      exchange(code as string, verifier),
    ]);

    expect(results.filter(r => r.data?.length === 1)).toHaveLength(1);
    expect(
      results.filter(r => r.error?.message.includes("invalid_grant")),
    ).toHaveLength(1);
  });

  it("refuses a code for another client or another redirect URI", async () => {
    const { data: otherId } = await register([CALLBACK]);
    const { verifier, challenge } = pkce();
    const { data: code } = await issueCode(challenge);
    const otherClient = await exchange(
      code as string,
      verifier,
      otherId as string,
    );

    expect(otherClient.error?.message).toContain("invalid_grant");

    const second = pkce();
    const { data: code2 } = await issueCode(second.challenge);
    const otherUri = await exchange(
      code2 as string,
      second.verifier,
      clientId,
      `${CALLBACK}/x`,
    );

    expect(otherUri.error?.message).toContain("invalid_grant");
  });

  it("refuses an expired code", async () => {
    const { verifier, challenge } = pkce();
    const { data: code } = await issueCode(challenge);
    await serviceClient()
      .from("mcp_codes")
      .update({ expires_at: new Date(Date.now() - 1000).toISOString() })
      .eq("user_id", admin.id)
      .is("used_at", null);
    const { error } = await exchange(code as string, verifier);

    expect(error?.message).toContain("invalid_grant");
  });

  it("resolves an access token to its account, and nothing else", async () => {
    const { access_token } = await tokens();
    const resolved = await anonClient().rpc("mcp_resolve_token", {
      p_access_token: access_token,
    });

    expect(resolved.data).toBe(admin.id);

    const nope = await anonClient().rpc("mcp_resolve_token", {
      p_access_token: "bm_at_nope",
    });

    expect(nope.data).toBeNull();

    const hash = createHash("sha256").update(access_token).digest("hex");
    await serviceClient()
      .from("mcp_tokens")
      .update({ expires_at: new Date(Date.now() - 1000).toISOString() })
      .eq("hash", hash);
    const expired = await anonClient().rpc("mcp_resolve_token", {
      p_access_token: access_token,
    });

    expect(expired.data).toBeNull();
  });

  it("rotates the refresh token and burns the family on reuse", async () => {
    const { refresh_token: rt1 } = await tokens();
    const refresh = (token: string) =>
      anonClient().rpc("mcp_refresh", {
        p_refresh_token: token,
        p_client_id: clientId,
      });
    const first = await refresh(rt1);

    expect(first.error).toBeNull();

    const { access_token: at2, refresh_token: rt2 } = first.data?.[0] ?? {};

    expect(rt2).toMatch(/^bm_rt_/);
    expect(rt2).not.toBe(rt1);

    // A reuse answers with no row rather than an error: raising would roll
    // the family's revocation back. The route reads no row as invalid_grant.
    const reuse = await refresh(rt1);

    expect(reuse.error).toBeNull();
    expect(reuse.data).toEqual([]);

    const afterBurn = await refresh(rt2 as string);

    expect(afterBurn.error?.message).toContain("invalid_grant");

    const resolved = await anonClient().rpc("mcp_resolve_token", {
      p_access_token: at2 as string,
    });

    expect(resolved.data).toBeNull();
  });

  it("refuses to refresh for a banned account, without burning the token", async () => {
    const { refresh_token: rt } = await tokens();
    const refresh = () =>
      anonClient().rpc("mcp_refresh", {
        p_refresh_token: rt,
        p_client_id: clientId,
      });
    localSql(
      `update auth.users set banned_until = now() + interval '1 hour' where id = '${admin.id}'`,
    );
    try {
      const refused = await refresh();

      expect(refused.error?.message).toContain("invalid_grant");
    } finally {
      localSql(
        `update auth.users set banned_until = null where id = '${admin.id}'`,
      );
    }

    // Unbanned, the same token works: the refusal changed nothing.
    const back = await refresh();
    expect(back.error).toBeNull();
    expect(back.data?.[0]?.refresh_token).toMatch(/^bm_rt_/);
  });

  it("keeps the tables out of reach", async () => {
    const anon = await anonClient().from("mcp_tokens").select();

    expect(anon.error !== null || anon.data?.length === 0).toBe(true);

    const authed = await authedClient(admin.accessToken)
      .from("mcp_codes")
      .select();

    expect(authed.error !== null || authed.data?.length === 0).toBe(true);
  });

  it("stores no token in clear", async () => {
    const { access_token, refresh_token } = await tokens();
    const { data } = await serviceClient().from("mcp_tokens").select("hash");
    const hashes = (data ?? []).map(r => r.hash);

    expect(hashes.length).toBeGreaterThan(0);
    expect(hashes).not.toContain(access_token);
    expect(hashes).not.toContain(refresh_token);
  });
});
