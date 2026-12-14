-- Administration › Connexions: the owner sees every open session of every
-- account and acts on them — sign one out, sign them all out, block the
-- account for a while or until unblocked, unblock it.
--
-- Each function refuses the connector token first (Claude never reaches the
-- security surface), then anyone but the owner (`BMOWN`). The server holds no
-- service_role key: these SECURITY DEFINER functions are the only way in, and
-- each does one job. Every action is written to the journal of the account it
-- targets, in the same transaction as the change.

-- ---------------------------------------------------------------------------
-- Journalled closing of an account's sessions
-- ---------------------------------------------------------------------------

-- Signs every session of the account out and journals each one as
-- `session_revoked` by the owner, with its device — in one statement, so that
-- every session closed gets exactly one event, whatever signs in meanwhile
-- (as `revoke_my_other_sessions`). Refresh tokens go with their session
-- (`refresh_tokens.session_id` is `on delete cascade`). The incident reaction
-- keeps `close_user_sessions`, which journals nothing. Internal: the owner's
-- functions below only.
create or replace function public.owner_close_user_sessions(p_user_id uuid)
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_count integer;
begin
  with closed as (
    delete from auth.sessions s
    where s.user_id = p_user_id
    returning s.id, s.user_id, s.user_agent
  )
  insert into public.account_events (
    user_id, kind, user_agent, session_id, detail
  )
  select c.user_id, 'session_revoked', c.user_agent, c.id,
         jsonb_build_object('by', 'owner')
  from closed c;
  get diagnostics v_count = row_count;

  return v_count;
end;
$$;

revoke execute on function public.owner_close_user_sessions(uuid)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Reading
-- ---------------------------------------------------------------------------

-- Every open session, with its account. The IP shown is the friend's, taken
-- from the login pass: Supabase's own `auth.sessions.ip` is that of Boardmate's
-- server for a session the app opened. A session without a pass (open before
-- the gate went live) falls back to Supabase's IP, flagged `ip_verified =
-- false`.
--
-- A blocked account has no session left (blocking signs it out), yet the owner
-- must still find it to unblock it: each one is listed once more, alone, with
-- every session column null.
create or replace function public.owner_sessions()
returns table (
  session_id uuid,
  user_id uuid,
  email text,
  created_at timestamptz,
  last_active_at timestamptz,
  user_agent text,
  ip inet,
  ip_verified boolean,
  country text,
  city text,
  banned_until timestamptz
)
language plpgsql
stable
security definer
set search_path to ''
as $$
begin
  if public.is_connector_call() then
    raise exception 'connector' using errcode = 'BMMCP';
  end if;

  if not public.is_owner() then
    raise exception 'owner' using errcode = 'BMOWN';
  end if;

  return query
    select s.id,
           u.id,
           u.email::text,
           s.created_at,
           coalesce(s.refreshed_at, s.updated_at, s.created_at),
           s.user_agent,
           coalesce(p.ip, s.ip),
           p.ip is not null,
           p.country,
           p.city,
           u.banned_until
    from auth.sessions s
    join auth.users u on u.id = s.user_id
    left join public.approved_sessions a on a.session_id = s.id
    left join public.login_passes p on p.id = a.pass_id
    union all
    select null, u.id, u.email::text, null, null, null, null, null, null, null,
           u.banned_until
    from auth.users u
    where u.banned_until > now()
      and not exists (select 1 from auth.sessions s where s.user_id = u.id)
    order by 3, 5 desc nulls last;
end;
$$;

-- ---------------------------------------------------------------------------
-- Signing out
-- ---------------------------------------------------------------------------

-- Signs one session out, any account's — the owner's own included: it is a
-- session, not a block (the page does not offer the one in use). An unknown
-- id answers BMNOF.
create or replace function public.owner_revoke_session(p_session_id uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_user uuid;
  v_user_agent text;
begin
  if public.is_connector_call() then
    raise exception 'connector' using errcode = 'BMMCP';
  end if;

  if not public.is_owner() then
    raise exception 'owner' using errcode = 'BMOWN';
  end if;

  delete from auth.sessions
  where id = p_session_id
  returning user_id, user_agent into v_user, v_user_agent;

  if not found then
    raise exception 'session not found' using errcode = 'BMNOF';
  end if;

  insert into public.account_events (
    user_id, kind, user_agent, session_id, detail
  )
  values (
    v_user, 'session_revoked', v_user_agent, p_session_id,
    jsonb_build_object('by', 'owner')
  );
end;
$$;

-- Signs every session of the account out; returns how many were closed.
create or replace function public.owner_revoke_all_sessions(p_user_id uuid)
returns integer
language plpgsql
security definer
set search_path to ''
as $$
begin
  if public.is_connector_call() then
    raise exception 'connector' using errcode = 'BMMCP';
  end if;

  if not public.is_owner() then
    raise exception 'owner' using errcode = 'BMOWN';
  end if;

  return public.owner_close_user_sessions(p_user_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Blocking
-- ---------------------------------------------------------------------------

-- Blocks the account and signs it out. Only the durations the page offers are
-- accepted — 1 h, 24 h, 7 days from now, give or take a minute for the trip
-- from the browser, or `'infinity'` (until unblocked) — so the function cannot
-- be used to set an arbitrary date. The spans are absolute hours, never
-- calendar days: under a session in Europe/Paris, `+ 7 days` across a DST
-- change is 167 or 169 hours, while the browser adds exactly 168.
-- `'infinity'` is stored as a hundred years: GoTrue cannot read `infinity`
-- back and then fails every request touching the account with a 500, even the
-- unban (same rule as the incident reaction).
--
-- The owner's account is never blocked (BMOWB): the owner must always keep a
-- way in. A blocked account is signed out everywhere and its Claude
-- connections are cut off.
create or replace function public.owner_block_account(
  p_user_id uuid,
  p_until timestamptz
)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_until timestamptz;
begin
  if public.is_connector_call() then
    raise exception 'connector' using errcode = 'BMMCP';
  end if;

  if not public.is_owner() then
    raise exception 'owner' using errcode = 'BMOWN';
  end if;

  if exists (select 1 from public.app_owner o where o.user_id = p_user_id) then
    raise exception 'owner account' using errcode = 'BMOWB';
  end if;

  if p_until = 'infinity'::timestamptz then
    v_until := now() + interval '100 years';
  elsif exists (
    select 1
    from unnest(array[
      interval '1 hour', interval '24 hours', interval '168 hours'
    ]) as d(span)
    where p_until between now() + d.span - interval '1 minute'
                      and now() + d.span + interval '1 minute'
  ) then
    v_until := p_until;
  else
    raise exception 'duration not offered' using errcode = '22023';
  end if;

  update auth.users
  set banned_until = v_until
  where id = p_user_id;

  if not found then
    raise exception 'account not found' using errcode = 'BMNOF';
  end if;

  insert into public.account_events (user_id, kind, detail)
  values (
    p_user_id,
    'account_blocked',
    jsonb_build_object('by', 'owner', 'until', v_until)
  );

  perform public.owner_close_user_sessions(p_user_id);
  -- Nor through Claude: the ban does not reach Boardmate's OAuth store.
  perform public.revoke_user_mcp_tokens(p_user_id, 'owner');
end;
$$;

-- Lifts the block. Journals `account_unblocked` only when the account was
-- blocked: unblocking a free account changes nothing worth recording. An
-- expired block is cleared as well, silently.
create or replace function public.owner_unblock_account(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_was timestamptz;
begin
  if public.is_connector_call() then
    raise exception 'connector' using errcode = 'BMMCP';
  end if;

  if not public.is_owner() then
    raise exception 'owner' using errcode = 'BMOWN';
  end if;

  select u.banned_until into v_was
  from auth.users u
  where u.id = p_user_id
  for update;

  if not found then
    raise exception 'account not found' using errcode = 'BMNOF';
  end if;

  update auth.users
  set banned_until = null
  where id = p_user_id;

  if v_was > now() then
    insert into public.account_events (user_id, kind, detail)
    values (p_user_id, 'account_unblocked', jsonb_build_object('by', 'owner'));
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on function public.owner_sessions() from public, anon;
revoke all on function public.owner_revoke_session(uuid) from public, anon;
revoke all on function public.owner_revoke_all_sessions(uuid) from public, anon;
revoke all on function public.owner_block_account(uuid, timestamptz) from public, anon;
revoke all on function public.owner_unblock_account(uuid) from public, anon;

grant execute on function public.owner_sessions() to authenticated;
grant execute on function public.owner_revoke_session(uuid) to authenticated;
grant execute on function public.owner_revoke_all_sessions(uuid) to authenticated;
grant execute on function public.owner_block_account(uuid, timestamptz) to authenticated;
grant execute on function public.owner_unblock_account(uuid) to authenticated;
