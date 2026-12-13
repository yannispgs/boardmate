-- Administration › Incidents: the owner lists the security incidents, opens
-- one with what the targeted account did around it, marks it handled, and
-- blocks or unblocks its IP.
--
-- Same guards as Administration › Connexions: the connector token is refused
-- first (Claude never reaches the security surface), then anyone but the owner
-- (`BMOWN`). These SECURITY DEFINER functions are the only way to the tables,
-- which have RLS on and no grant to `authenticated`. The owner's « handled »
-- state lives in `security_incidents.handled_at` / `handled_by` (Task 1's
-- schema), apart from `processed_at`, which is the cron's own.

-- ---------------------------------------------------------------------------
-- Reading
-- ---------------------------------------------------------------------------

-- The most recent incidents first. `p_limit` bounds the page: a year of
-- incidents is kept, the screen shows the latest ones.
create or replace function public.owner_incidents(p_limit integer default 200)
returns setof public.security_incidents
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
    select *
    from public.security_incidents i
    order by i.occurred_at desc, i.id desc
    limit greatest(p_limit, 0);
end;
$$;

-- One incident, and what lets the owner judge it: the journal of the account
-- it targets and the account's own changes in `audit_log`, both from 24 h
-- before to 24 h after — was it this account alone, would a narrower block
-- do? Plus the account as it is now (`null` when the incident names no
-- account, e.g. an address nobody has), whether the incident's IP is blocked
-- right now, and until when.
--
-- The journal comes without its IP column: the owner reads the place and the
-- device there, as the friend does in « Mon compte »; the incident itself
-- carries the IP that matters.
create or replace function public.owner_incident(p_id bigint)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_inc public.security_incidents%rowtype;
  v_from timestamptz;
  v_to timestamptz;
begin
  if public.is_connector_call() then
    raise exception 'connector' using errcode = 'BMMCP';
  end if;

  if not public.is_owner() then
    raise exception 'owner' using errcode = 'BMOWN';
  end if;

  select * into v_inc
  from public.security_incidents i
  where i.id = p_id;

  if not found then
    raise exception 'incident not found' using errcode = 'BMNOF';
  end if;

  v_from := v_inc.occurred_at - interval '24 hours';
  v_to := v_inc.occurred_at + interval '24 hours';

  return jsonb_build_object(
    'incident', to_jsonb(v_inc),
    'events', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', e.id,
          'occurred_at', e.occurred_at,
          'kind', e.kind,
          'country', e.country,
          'city', e.city,
          'user_agent', e.user_agent,
          'detail', e.detail
        )
        order by e.occurred_at desc, e.id desc
      )
      from public.account_events e
      where e.user_id = v_inc.user_id
        and e.occurred_at between v_from and v_to
    ), '[]'::jsonb),
    'audit', coalesce((
      select jsonb_agg(to_jsonb(a) order by a.occurred_at desc, a.id desc)
      from public.audit_log a
      where a.actor_id = v_inc.user_id
        and a.occurred_at between v_from and v_to
    ), '[]'::jsonb),
    'account', (
      select jsonb_build_object('email', u.email, 'banned_until', u.banned_until)
      from auth.users u
      where u.id = v_inc.user_id
    ),
    'ip_blocked', v_inc.ip is not null and public.is_ip_blocked(v_inc.ip),
    -- Its end while blocked: null then means « until unblocked ».
    'ip_blocked_until', (
      select b.until
      from public.blocked_ips b
      where b.ip = v_inc.ip
        and (b.until is null or b.until > now())
    )
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Handling
-- ---------------------------------------------------------------------------

-- « Marquer traité »: the owner has looked at it. Marking it again keeps the
-- first mark. An unknown id answers BMNOF.
create or replace function public.owner_mark_incident_handled(p_id bigint)
returns void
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

  update public.security_incidents
  set handled_at = coalesce(handled_at, now()),
      handled_by = coalesce(handled_by, (select auth.uid()))
  where id = p_id;

  if not found then
    raise exception 'incident not found' using errcode = 'BMNOF';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Blocked IPs
-- ---------------------------------------------------------------------------

-- Blocks an IP, for the durations offered for accounts: 1 h, 24 h, 7 days
-- from now (absolute hours, ± 1 min for the trip from the browser — see
-- `owner_block_account`), or `'infinity'`, until unblocked. Unlike a ban,
-- « until unblocked » is stored as `until = null`, the table's own meaning
-- (`is_ip_blocked`, the automatic reaction): GoTrue never reads this table, so
-- `infinity` would be harmless, but one convention per table is easier to read.
-- A block already there is replaced: the owner's latest choice wins.
--
-- A server's IP — one a pass-approved session came from, i.e. Vercel — is
-- never blocked (BMSRV): every friend's sign-in would be refused. Nor is the
-- owner's own (BMOWI), nor a range.
create or replace function public.owner_block_ip(
  p_ip inet,
  p_until timestamptz,
  -- The incident that led to it, if any: none when blocked from elsewhere.
  p_incident_id bigint default null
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

  -- One address, never a range: `10.0.0.0/8` would block a whole network.
  if p_ip is null
     or masklen(p_ip) <> (case family(p_ip) when 4 then 32 else 128 end) then
    raise exception 'not a single IP' using errcode = '22023';
  end if;

  if exists (select 1 from public.server_ips() s where s = p_ip) then
    raise exception 'server IP' using errcode = 'BMSRV';
  end if;

  -- The owner's own address — that of any session the owner has open: the
  -- friend's IP from the pass when there is one, else Supabase's — would shut
  -- the owner out of the app, with no screen left to undo it (BMOWI).
  if exists (
    select 1
    from auth.sessions s
    join public.app_owner o on o.user_id = s.user_id
    left join public.approved_sessions a on a.session_id = s.id
    left join public.login_passes p on p.id = a.pass_id
    where coalesce(p.ip, s.ip) = p_ip
  ) then
    raise exception 'owner IP' using errcode = 'BMOWI';
  end if;

  if p_until = 'infinity'::timestamptz then
    v_until := null;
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

  insert into public.blocked_ips (
    ip, blocked_at, until, reason, incident_id, blocked_by
  )
  values (p_ip, now(), v_until, 'owner', p_incident_id, (select auth.uid()))
  on conflict (ip) do update
    set blocked_at = excluded.blocked_at,
        until = excluded.until,
        reason = excluded.reason,
        incident_id = excluded.incident_id,
        blocked_by = excluded.blocked_by;
end;
$$;

-- Lifts the block. An IP that is not blocked is left as it is, silently: the
-- outcome the owner asked for holds either way.
create or replace function public.owner_unblock_ip(p_ip inet)
returns void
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

  if p_ip is null
     or masklen(p_ip) <> (case family(p_ip) when 4 then 32 else 128 end) then
    raise exception 'not a single IP' using errcode = '22023';
  end if;

  delete from public.blocked_ips where ip = p_ip;
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on function public.owner_incidents(integer) from public, anon;
revoke all on function public.owner_incident(bigint) from public, anon;
revoke all on function public.owner_mark_incident_handled(bigint) from public, anon;
revoke all on function public.owner_block_ip(inet, timestamptz, bigint) from public, anon;
revoke all on function public.owner_unblock_ip(inet) from public, anon;

grant execute on function public.owner_incidents(integer) to authenticated;
grant execute on function public.owner_incident(bigint) to authenticated;
grant execute on function public.owner_mark_incident_handled(bigint) to authenticated;
grant execute on function public.owner_block_ip(inet, timestamptz, bigint) to authenticated;
grant execute on function public.owner_unblock_ip(inet) to authenticated;
