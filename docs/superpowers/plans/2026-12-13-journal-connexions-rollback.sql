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
