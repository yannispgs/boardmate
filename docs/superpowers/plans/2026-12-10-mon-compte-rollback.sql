-- Rollback of the « Mon compte » migrations, newest first.
--
-- NOT covered by this file: the hosted `email_change` auth email template
-- (subject/content). If the feature is rolled back, restore it to its previous
-- value through the Management API.

-- 20261210130000_account_mcp_connections.sql
drop function if exists public.revoke_my_mcp_connection(uuid);
drop function if exists public.my_mcp_connections();
alter table public.mcp_tokens drop column if exists created_at;

-- 20261210120000_account_sessions.sql
drop function if exists public.revoke_my_session(uuid);
drop function if exists public.my_sessions();
drop function if exists public.my_roles();
