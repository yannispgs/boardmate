-- Rollback of the « journal du compte, connexions et incidents » batch.
--
-- FIRST disable the hook through the Management API (dev / prod), or nobody
-- can sign in once `public.login_gate` is gone:
--   PATCH /v1/projects/<ref>/config/auth  {"hook_custom_access_token_enabled": false}
--
-- Replayable, even after a complete rollback: every drop is `if exists`, and
-- the functions put back to their previous definitions are created without
-- checking their bodies (below), because on a second run the tables they read
-- (`approved_sessions`, `login_passes`…) are already gone; the ones of this
-- batch among them are dropped again further down. Each task adds its own
-- objects at the top, in reverse order of creation.
--
-- Round 4 (ruling R30) needs nothing of its own: `security_incidents.ip_verified`
-- goes with its table (Task 1), and the functions it changed are dropped or
-- put back below like the others.
--
-- Not dropped: the extensions `dblink`, `pg_cron`, `pg_net` (harmless, and
-- `pg_net` predates this batch) and the Vault secrets `login_pass_secret_sha256`,
-- `incident_writer_password` and `incident_writer_host` (remove them by hand
-- from the dashboard if wanted).

-- Session-level, reset at the end: `login_gate` (`%rowtype`) would otherwise
-- be refused once its tables are dropped.
set check_function_bodies = off;

-- Final review: a banned account cannot refresh its Claude connection. Back to
-- the refresh of 20261207130000_mcp_oauth_store (grants kept by `create or
-- replace`). The tokens already revoked at a ban stay revoked.
create or replace function public.mcp_refresh(
  p_refresh_token text,
  p_client_id uuid
)
returns table (access_token text, refresh_token text, expires_in int)
language plpgsql
volatile
security definer
set search_path to 'public', 'extensions', 'pg_temp'
as $$
declare
  v_hash text := public.mcp_hash(p_refresh_token);
  v_token public.mcp_tokens;
begin
  update public.mcp_tokens
  set used_at = now()
  where hash = v_hash
    and kind = 'refresh'
    and client_id = p_client_id
    and used_at is null
    and revoked_at is null
    and expires_at > now()
  returning * into v_token;

  if v_token.hash is null then
    update public.mcp_tokens t
    set revoked_at = now()
    where t.revoked_at is null
      and t.family = (
        select r.family
        from public.mcp_tokens r
        where r.hash = v_hash
          and r.kind = 'refresh'
          and r.client_id = p_client_id
          and r.used_at is not null
      );

    if found then
      return;
    end if;

    raise exception 'invalid_grant';
  end if;

  update public.mcp_tokens
  set revoked_at = now()
  where family = v_token.family
    and kind = 'access'
    and revoked_at is null;

  return query
  select * from public.mcp_new_tokens(v_token.family, v_token.client_id, v_token.user_id);
end;
$$;


-- Task 8 fix: the gate checks the visitor's IP (the pass's). The two
-- functions go back to their previous definitions (grants are kept by
-- `create or replace`).
create or replace function public.login_gate(event jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  -- The answer is the same whatever the reason: a refused visitor learns
  -- nothing about why.
  c_refusal constant jsonb := jsonb_build_object(
    'error',
    jsonb_build_object('http_code', 403, 'message', 'Connexion refusée')
  );
  -- Keys and message used several times below, named once.
  c_claims constant text := 'claims';
  c_session_id constant text := 'session_id';
  c_kind constant text := 'kind';
  c_unrecorded constant text := 'login_gate: incident not recorded: ';
  v_sid uuid := (event->c_claims->>c_session_id)::uuid;
  v_incident jsonb;
  v_uid uuid := (event->>'user_id')::uuid;
  v_method text := event->>'authentication_method';
  v_sess auth.sessions%rowtype;
  v_email text;
  v_pass public.login_passes%rowtype;
begin
  select * into v_sess from auth.sessions s where s.id = v_sid;
  select u.email into v_email from auth.users u where u.id = v_uid;

  v_incident := jsonb_build_object(
    'user_id', v_uid,
    'email', v_email,
    'ip', v_sess.ip,
    'user_agent', v_sess.user_agent,
    'auth_method', v_method,
    c_session_id, v_sid
  );

  -- 0. No session to approve: nothing the app could have asked for. Refused
  -- like any other outsider (a 403, never an error further down).
  if v_sid is null then
    begin
      perform public.write_incident_autonomously(
        v_incident || jsonb_build_object(c_kind, 'out_of_app_login')
      );
    exception when others then
      raise warning using message = c_unrecorded || sqlerrm;
    end;
    return c_refusal;
  end if;

  -- 1. A session approved before: a refresh.
  if exists (
    select 1 from public.approved_sessions a where a.session_id = v_sid
  ) then
    return jsonb_build_object(c_claims, event->c_claims);
  end if;

  -- 2. A blocked IP, unless it is one the app's own server signs in from: that
  -- one must never be locked out, even by a hand-made block.
  if public.is_ip_blocked(v_sess.ip)
     and not exists (select 1 from public.server_ips() s where s = v_sess.ip) then
    begin
      perform public.write_incident_autonomously(
        v_incident || jsonb_build_object(c_kind, 'blocked_ip_login')
      );
    exception when others then
      -- The refusal matters more than its trace: still refuse.
      raise warning using message = c_unrecorded || sqlerrm;
    end;
    return c_refusal;
  end if;

  -- 3. A pass from the app: the latest live one. `for update` makes two
  -- concurrent sign-ins wait on each other, so only one consumes it.
  select * into v_pass
  from public.login_passes p
  where p.user_id = v_uid
    and p.consumed_at is null
    and p.expires_at > now()
  order by p.created_at desc, p.id desc
  limit 1
  for update;

  if found then
    update public.login_passes
    set consumed_at = now(), session_id = v_sid
    where id = v_pass.id;

    insert into public.approved_sessions (session_id, user_id, pass_id)
    values (v_sid, v_uid, v_pass.id);

    -- The journal carries what Vercel saw of the friend (the pass), not the
    -- session's IP, which is Vercel's own.
    insert into public.account_events (
      user_id, kind, ip, country, city, user_agent, session_id
    )
    values (
      v_uid, 'login', v_pass.ip, v_pass.country, v_pass.city,
      v_pass.user_agent, v_sid
    );

    -- The session goes through, so this transaction commits: a plain insert.
    if v_pass.country is not null and v_pass.country is distinct from 'FR' then
      insert into public.security_incidents (
        kind, user_id, email, ip, country, city, user_agent, auth_method,
        session_id
      )
      values (
        'foreign_login', v_uid, v_email, v_pass.ip, v_pass.country,
        v_pass.city, v_pass.user_agent, v_method, v_sid
      );
    end if;

    return jsonb_build_object(c_claims, event->c_claims);
  end if;

  -- 4. Anything else came from outside the app.
  begin
    perform public.write_incident_autonomously(
      v_incident || jsonb_build_object(c_kind, 'out_of_app_login')
    );
  exception when others then
    raise warning using message = c_unrecorded || sqlerrm;
  end;

  return c_refusal;
end;
$$;

create or replace function public.purge_security_history()
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_cutoff constant timestamptz := now() - interval '1 year';
begin
  if public.is_connector_call() then
    raise exception 'connector' using errcode = 'BMMCP';
  end if;

  delete from public.account_events
  where occurred_at < v_cutoff;

  delete from public.security_incidents
  where occurred_at < v_cutoff;

  delete from public.login_passes
  where created_at < v_cutoff;

  delete from public.app_refusals
  where occurred_at < v_cutoff;

  delete from public.approved_sessions a
  where not exists (select 1 from auth.sessions s where s.id = a.session_id);
end;
$$;

-- Task 8: Administration › Incidents (`handled_at` / `handled_by` are Task 1's
-- columns, dropped with its table)
drop function if exists public.owner_unblock_ip(inet);
drop function if exists public.owner_block_ip(inet, timestamptz, bigint);
drop function if exists public.owner_mark_incident_handled(bigint);
drop function if exists public.owner_incident(bigint);
drop function if exists public.owner_incidents(integer);

-- Task 7: Administration › Connexions
drop function if exists public.owner_unblock_account(uuid);
drop function if exists public.owner_block_account(uuid, timestamptz);
drop function if exists public.owner_revoke_all_sessions(uuid);
drop function if exists public.owner_revoke_session(uuid);
drop function if exists public.owner_sessions();
drop function if exists public.owner_close_user_sessions(uuid);

-- Task 6: the account journal
drop function if exists public.my_account_events(integer);
-- « Déconnecter tous les autres appareils » goes back to GoTrue only with the
-- app version before Task 6 (its adapter calls this function).
drop function if exists public.revoke_my_other_sessions();
drop trigger if exists on_auth_user_email_changed on auth.users;
drop function if exists public.log_email_changed();
-- The lot-1 functions it recreated, back to their previous definitions (no
-- journal insert). Grants are kept by `create or replace`. The events already
-- written stay in `account_events` (dropped with Task 1's objects).
-- Both start with the app's connector guard, written once here: a DO block
-- builds them with `format()` (the bodies are otherwise verbatim).
do $task6$
declare
  c_guard constant text := $guard$
  if public.is_connector_call() then
    raise exception 'connector' using errcode = 'BMMCP';
  end if;
$guard$;
begin
  execute format($sql$
create or replace function public.revoke_my_session(p_session uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $body$
begin%1$s
  -- Signing out the session in use is the sign-out button's job, not this.
  if p_session = nullif((select auth.jwt()) ->> 'session_id', '')::uuid then
    raise exception 'current session' using errcode = 'BMCUR';
  end if;

  delete from auth.sessions
  where id = p_session and user_id = (select auth.uid());

  if not found then
    raise exception 'session not found' using errcode = 'BMNOF';
  end if;
end;
$body$
$sql$, c_guard);

  execute format($sql$
create or replace function public.revoke_my_mcp_connection(p_family uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $body$
begin%1$s
  if not exists (
    select 1
    from public.mcp_tokens
    where family = p_family and user_id = (select auth.uid())
  ) then
    raise exception 'connection not found' using errcode = 'BMNOF';
  end if;

  update public.mcp_tokens
  set revoked_at = now()
  where family = p_family
    and user_id = (select auth.uid())
    and revoked_at is null;
end;
$body$
$sql$, c_guard);
end;
$task6$;

create or replace function public.mcp_exchange_code(
  p_code text,
  p_verifier text,
  p_client_id uuid,
  p_redirect_uri text
)
returns table (access_token text, refresh_token text, expires_in int)
language plpgsql
volatile
security definer
set search_path to 'public', 'extensions', 'pg_temp'
as $$
declare
  v_code public.mcp_codes;
begin
  update public.mcp_codes
  set used_at = now()
  where hash = public.mcp_hash(p_code)
    and used_at is null
    and expires_at > now()
  returning * into v_code;

  if v_code.hash is null
    or v_code.client_id is distinct from p_client_id
    or v_code.redirect_uri is distinct from p_redirect_uri
    or translate(rtrim(encode(extensions.digest(p_verifier, 'sha256'), 'base64'), '='), '+/', '-_')
      is distinct from v_code.code_challenge
  then
    raise exception 'invalid_grant';
  end if;

  return query
  select * from public.mcp_new_tokens(gen_random_uuid(), v_code.client_id, v_code.user_id);
end;
$$;

-- Task 5: what the alert e-mail reads of an incident
drop function if exists public.incident_for_notification(text, bigint);

-- Task 3: deferred reaction, notification, purge
-- The jobs first: a job left behind calls a dropped function every minute.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'security-incidents') then
      perform cron.unschedule('security-incidents');
    end if;
    if exists (select 1 from cron.job where jobname = 'security-purge') then
      perform cron.unschedule('security-purge');
    end if;
  end if;
end;
$$;
drop function if exists public.purge_security_history();
drop function if exists public.process_security_incidents();
drop function if exists public.owner_session_ips();
drop function if exists public.revoke_user_mcp_tokens(uuid, text);
drop function if exists public.close_user_sessions(uuid);
-- Accounts banned by the reaction or by the owner stay banned
-- (`auth.users.banned_until`; « until unblocked » is a hundred years): review
-- them, and lift them by hand if wanted, BEFORE the tables go —
--   select u.id, u.email, u.banned_until from auth.users u
--   where u.banned_until > now();
--   update auth.users set banned_until = null where id = '<id>';
-- Their Claude tokens revoked at the ban stay revoked: Claude asks to be
-- connected again. The Vault secrets
-- `security_notify_url` and `security_notify_secret` are left too.

-- Task 2: the login_gate hook
-- The hook MUST be disabled (see the top) before this drop: with the hook
-- still on and its function gone, every sign-in and refresh fails.
drop function if exists public.approve_existing_sessions();
drop function if exists public.login_gate(jsonb);
drop function if exists public.write_incident_autonomously(jsonb);
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'bm_incident_writer') then
    -- Explicit revokes: `drop owned` needs the role's own privileges.
    if to_regclass('public.security_incidents') is not null then
      execute 'drop policy if exists security_incidents_writer_insert on public.security_incidents';
      execute 'revoke all on table public.security_incidents from bm_incident_writer';
      execute 'revoke all on sequence public.security_incidents_id_seq from bm_incident_writer';
    end if;
    execute 'revoke all on schema public from bm_incident_writer';
    execute 'drop role bm_incident_writer';
  end if;
end;
$$;
-- `usage` on schema public granted to supabase_auth_admin is left: harmless,
-- and Supabase's own hooks documentation grants it too.

-- Task 1: schema, owner, login pass
drop function if exists public.is_ip_blocked_for_server(text, inet);
drop function if exists public.report_app_refusal(text, text, text);
drop function if exists public.revoke_login_pass(text, text, text, inet);
drop function if exists public.issue_login_pass(text, text, text, text, inet, text, text, text);
drop function if exists public.login_account_of(text, text);
drop function if exists public.check_server_secret(text);
drop function if exists public.is_ip_blocked(inet);
drop function if exists public.server_ips();
drop function if exists public.is_owner();
drop table if exists public.blocked_ips;
drop table if exists public.app_refusals;
drop table if exists public.security_incidents;
drop table if exists public.account_events;
drop table if exists public.approved_sessions;
drop table if exists public.login_passes;
drop table if exists public.app_owner;

reset check_function_bodies;
