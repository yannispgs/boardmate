-- Rollback of the « Mon compte » migrations, newest first.

-- 20261210120000_account_sessions.sql
drop function if exists public.revoke_my_session(uuid);
drop function if exists public.my_sessions();
drop function if exists public.my_roles();
