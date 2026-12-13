-- Rollback of the « journal du compte, connexions et incidents » batch.
--
-- FIRST disable the hook through the Management API (dev / prod), or nobody
-- can sign in once `public.login_gate` is gone:
--   PATCH /v1/projects/<ref>/config/auth  {"hook_custom_access_token_enabled": false}
--
-- Replayable: every statement is `if exists`. Each task adds its own objects
-- at the top, in reverse order of creation.
--
-- Not dropped: the extensions `dblink`, `pg_cron`, `pg_net` (harmless, and
-- `pg_net` predates this batch) and the Vault secrets `login_pass_secret_sha256`
-- and `incident_writer_password` (remove them by hand from the dashboard if
-- wanted).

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
create or replace function public.revoke_my_session(p_session uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $$
begin
  if public.is_connector_call() then
    raise exception 'connector' using errcode = 'BMMCP';
  end if;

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
$$;

create or replace function public.revoke_my_mcp_connection(p_family uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $$
begin
  if public.is_connector_call() then
    raise exception 'connector' using errcode = 'BMMCP';
  end if;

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
$$;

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
drop function if exists public.close_user_sessions(uuid);
-- Accounts banned by the reaction stay banned (`auth.users.banned_until`):
-- review and lift them by hand if wanted. The Vault secrets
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
