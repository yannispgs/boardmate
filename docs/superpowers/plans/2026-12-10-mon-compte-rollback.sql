-- Rollback of the « Mon compte » migrations, newest first.

-- 20261210130000_account_mcp_connections.sql
drop function if exists public.revoke_my_mcp_connection(uuid);
drop function if exists public.my_mcp_connections();
alter table public.mcp_tokens drop column created_at;

-- 20261210120000_account_sessions.sql
drop function if exists public.revoke_my_session(uuid);
drop function if exists public.my_sessions();
drop function if exists public.my_roles();
