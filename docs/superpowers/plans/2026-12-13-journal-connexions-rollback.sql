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
-- `pg_net` predates this batch) and the Vault secret `login_pass_secret_sha256`
-- (remove it by hand from the dashboard if wanted).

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
