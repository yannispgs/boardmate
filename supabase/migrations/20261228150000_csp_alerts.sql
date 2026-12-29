-- The e-mails that tell the owner the Content-Security-Policy blocked
-- something. How often they leave is decided here, for all the instances of the
-- server:
-- - one e-mail per kind of violation (directive and blocked origin), then
--   silence for 30 days, or 7 for a script;
-- - an attempt counts as sent once confirmed only; until then, its kind may be
--   tried again after an hour;
-- - three attempts per 24 hours, all kinds together, one of them kept for the
--   directives that matter most;
-- - one row per attempt, purged after 30 days: 90 rows at most.
--
-- Additive: the version of the app already deployed keeps working.
-- Undone by docs/superpowers/plans/2026-12-28-csp-alerts-down.sql.

create table public.csp_alerts (
  id bigint primary key generated always as identity,
  directive text not null check (length(directive) between 1 and 40),
  -- An origin or a keyword (`inline`…), never a path.
  blocked text not null check (length(blocked) between 1 and 100),
  attempted_at timestamptz not null,
  -- The e-mail left: its kind stays silent for days, not for an hour.
  sent boolean not null default false
);

-- Only the two functions below touch it. Supabase grants every new table to
-- `anon` and `authenticated`; RLS without a policy is a second lock.
alter table public.csp_alerts enable row level security;
revoke all on table public.csp_alerts from anon, authenticated;
revoke all on sequence public.csp_alerts_id_seq from anon, authenticated;

-- Reserves one e-mail about this kind of violation. Returns the attempt's id
-- and the owner's address, or null when none may leave; a refusal records
-- nothing. One reservation at a time, until the end of the transaction: the
-- time is read once the lock is held, so that a request that waited sees the
-- previous one in the past.
create function public.reserve_csp_alert(
  p_secret text,
  p_directive text,
  p_blocked text
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  -- The same list as PRIORITY in src/lib/security/csp-report.ts.
  v_priority constant text[] := array[
    'base-uri', 'connect-src', 'object-src',
    'script-src', 'script-src-attr', 'script-src-elem', 'worker-src'
  ];
  -- The e-mail announces it: silenceDays in src/lib/security/csp-alert.ts.
  v_silence constant interval :=
    case when p_directive like 'script-src%' then '7 days' else '30 days' end;
  v_owner_email text;
  v_now timestamptz;
  v_attempts int;
  v_others int;
  v_id bigint;
begin
  if public.is_connector_call() then
    raise exception 'connector' using errcode = 'BMMCP';
  end if;

  perform public.check_server_secret(p_secret);

  select u.email into v_owner_email
  from public.app_owner o
  join auth.users u on u.id = o.user_id;
  -- Nobody to write to: a setup fault, which must not use up an attempt.
  if v_owner_email is null then
    raise exception 'no owner to alert' using errcode = 'no_data_found';
  end if;

  perform pg_advisory_xact_lock(hashtext('public.reserve_csp_alert'));
  v_now := clock_timestamp();

  delete from public.csp_alerts a
  where a.attempted_at <= v_now - interval '30 days';

  select count(*), count(*) filter (where a.directive <> all (v_priority))
  into v_attempts, v_others
  from public.csp_alerts a
  where a.attempted_at > v_now - interval '24 hours';

  if v_attempts >= 3
    or (v_others >= 2 and p_directive <> all (v_priority))
    or exists (
      select from public.csp_alerts a
      where a.directive = p_directive
        and a.blocked = p_blocked
        and a.attempted_at >
          v_now - case when a.sent then v_silence else interval '1 hour' end
    )
  then
    return null;
  end if;

  insert into public.csp_alerts (directive, blocked, attempted_at)
  values (p_directive, p_blocked, v_now)
  returning id into v_id;

  return jsonb_build_object('id', v_id, 'owner_email', v_owner_email);
end;
$$;

-- The e-mail of this attempt left.
create function public.confirm_csp_alert(p_secret text, p_id bigint)
returns void
language plpgsql
security definer
set search_path to ''
as $$
begin
  if public.is_connector_call() then
    raise exception 'connector' using errcode = 'BMMCP';
  end if;

  perform public.check_server_secret(p_secret);

  update public.csp_alerts set sent = true where id = p_id;
end;
$$;

-- The server calls them without a signed-in user; the secret is the lock.
-- `authenticated` too, like the other secret-locked RPCs.
revoke execute on function public.reserve_csp_alert(text, text, text)
  from public;
revoke execute on function public.confirm_csp_alert(text, bigint) from public;
grant execute on function public.reserve_csp_alert(text, text, text)
  to anon, authenticated;
grant execute on function public.confirm_csp_alert(text, bigint)
  to anon, authenticated;

notify pgrst, 'reload schema';
