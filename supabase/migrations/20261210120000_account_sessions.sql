-- « Mon compte »: the signed-in account reads its own roles and sessions, and
-- signs out its other sessions.
--
-- `auth.sessions` is not exposed through PostgREST, so each read and each
-- revocation goes through a SECURITY DEFINER function pinned to `auth.uid()`:
-- the caller can never name a user, only a session of their own. Each refuses
-- the connector's internal token first — Claude only reads the app, and these
-- are the account's own security surface, not data to hand it.

-- The roles the account really holds. It reads `user_roles` itself, never the
-- simulation: an administrator previewing a narrower role is still what they are.
create or replace function public.my_roles()
returns table (id uuid, label text, description text)
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  if public.is_connector_call() then
    raise exception 'connector' using errcode = 'BMMCP';
  end if;

  return query
    select r.id, r.label, r.description
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    where ur.user_id = (select auth.uid())
    order by r.label;
end;
$$;

-- The account's sessions, the one in use first. A session never refreshed has
-- only `updated_at`/`created_at` to say when it was last alive.
create or replace function public.my_sessions()
returns table (
  id uuid,
  created_at timestamptz,
  last_active_at timestamptz,
  user_agent text,
  current boolean
)
language plpgsql
stable
security definer
set search_path to 'public', 'auth', 'pg_temp'
as $$
declare
  v_current uuid := nullif((select auth.jwt()) ->> 'session_id', '')::uuid;
begin
  if public.is_connector_call() then
    raise exception 'connector' using errcode = 'BMMCP';
  end if;

  return query
    select s.id,
           s.created_at,
           coalesce(s.refreshed_at, s.updated_at, s.created_at),
           s.user_agent,
           s.id = v_current
    from auth.sessions s
    where s.user_id = (select auth.uid())
    order by (s.id = v_current) desc,
             coalesce(s.refreshed_at, s.updated_at, s.created_at) desc;
end;
$$;

-- Signs out one of the account's other sessions. Another account's session and
-- an unknown one answer the same way (BMNOF), so ids cannot be probed.
create or replace function public.revoke_my_session(p_session uuid)
returns void
language plpgsql
security definer
set search_path to 'public', 'auth', 'pg_temp'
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

revoke all on function public.my_roles() from public, anon;
revoke all on function public.my_sessions() from public, anon;
revoke all on function public.revoke_my_session(uuid) from public, anon;
grant execute on function public.my_roles() to authenticated;
grant execute on function public.my_sessions() to authenticated;
grant execute on function public.revoke_my_session(uuid) to authenticated;
