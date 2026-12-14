-- Server IPs stay unblockable after their sessions end.
--
-- `server_ips()` read the IPs of pass-approved sessions still open: once
-- Vercel's sessions from an IP had all ended (signed out, expired, purged),
-- that IP could be blocked again — by hand or by the incident reaction — and
-- every friend's sign-in through it refused. The spec says « une IP déjà vue »:
-- seen once is enough. The gate now remembers each IP it approves a session
-- from with a pass, and `server_ips()` answers both sets. Kept a year after it
-- was last seen, like the rest of the security history.

create table public.server_ips_seen (
  ip inet primary key,
  last_seen_at timestamptz not null default now()
);

-- Private like every table of the gate: only the SECURITY DEFINER functions
-- read or write it.
alter table public.server_ips_seen enable row level security;
revoke all on table public.server_ips_seen from anon, authenticated;

-- The servers already known: those of the sessions open now.
insert into public.server_ips_seen (ip)
select distinct s.ip
from auth.sessions s
join public.approved_sessions a on a.session_id = s.id
where a.pass_id is not null
  and s.ip is not null
on conflict (ip) do nothing;

create or replace function public.server_ips()
returns setof inet
language sql
stable
security definer
set search_path to ''
as $$
  select s.ip
  from auth.sessions s
  join public.approved_sessions a on a.session_id = s.id
  where a.pass_id is not null
    and s.ip is not null
  union
  select v.ip
  from public.server_ips_seen v;
$$;

-- The gate, as before, plus the IP remembered on each approval with a pass.
--
-- Through the app, the session is opened by Boardmate's server (Supabase
-- records its IP) for a visitor elsewhere (the pass records theirs): the two
-- always differ. The same address on both means the visitor got a pass
-- through the app, then signed in straight to Supabase with the code from the
-- mailbox: refused as out-of-app. And only a session IP that differs from the
-- pass's is remembered as a server's — otherwise anyone with a mailbox code
-- could make their own IP unblockable for a year. IPv4 addresses are compared
-- without an IPv4-mapped IPv6 prefix (`::ffff:`), whichever side carries it.
create or replace function public.login_gate(event jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  -- The answer is the same whatever the reason: a refused visitor learns
  -- nothing about why.
  c_refusal constant jsonb := jsonb_build_object(
    'error',
    jsonb_build_object('http_code', 403, 'message', 'Connexion refusée')
  );
  v_sid uuid := (event->'claims'->>'session_id')::uuid;
  v_incident jsonb;
  v_uid uuid := (event->>'user_id')::uuid;
  v_method text := event->>'authentication_method';
  v_sess auth.sessions%rowtype;
  v_email text;
  v_pass public.login_passes%rowtype;
  v_sess_host text;
  v_pass_host text;
begin
  select * into v_sess from auth.sessions s where s.id = v_sid;
  select u.email into v_email from auth.users u where u.id = v_uid;

  v_incident := jsonb_build_object(
    'user_id', v_uid,
    'email', v_email,
    'ip', v_sess.ip,
    'user_agent', v_sess.user_agent,
    'auth_method', v_method,
    'session_id', v_sid
  );

  -- 0. No session to approve: nothing the app could have asked for. Refused
  -- like any other outsider (a 403, never an error further down).
  if v_sid is null then
    begin
      perform public.write_incident_autonomously(
        v_incident || jsonb_build_object('kind', 'out_of_app_login')
      );
    exception when others then
      raise warning 'login_gate: incident not recorded: %', sqlerrm;
    end;
    return c_refusal;
  end if;

  -- 1. A session approved before: a refresh.
  if exists (
    select 1 from public.approved_sessions a where a.session_id = v_sid
  ) then
    return jsonb_build_object('claims', event->'claims');
  end if;

  -- 2. A blocked IP, unless it is one the app's own server signs in from: that
  -- one must never be locked out, even by a hand-made block.
  if public.is_ip_blocked(v_sess.ip)
     and not exists (select 1 from public.server_ips() s where s = v_sess.ip) then
    begin
      perform public.write_incident_autonomously(
        v_incident || jsonb_build_object('kind', 'blocked_ip_login')
      );
    exception when others then
      -- The refusal matters more than its trace: still refuse.
      raise warning 'login_gate: incident not recorded: %', sqlerrm;
    end;
    return c_refusal;
  end if;

  -- 3. A pass from the app: the latest live one. `for update` makes two
  -- concurrent sign-ins wait on each other, so only one consumes it.
  select * into v_pass
  from public.login_passes p
  where p.user_id = v_uid
    and p.consumed_at is null
    and p.expires_at > now()
  order by p.created_at desc, p.id desc
  limit 1
  for update;

  if found then
    v_sess_host := regexp_replace(host(v_sess.ip), '^::ffff:', '', 'i');
    v_pass_host := regexp_replace(host(v_pass.ip), '^::ffff:', '', 'i');

    if v_sess_host = v_pass_host then
      begin
        perform public.write_incident_autonomously(
          v_incident || jsonb_build_object('kind', 'out_of_app_login')
        );
      exception when others then
        raise warning 'login_gate: incident not recorded: %', sqlerrm;
      end;
      return c_refusal;
    end if;

    update public.login_passes
    set consumed_at = now(), session_id = v_sid
    where id = v_pass.id;

    insert into public.approved_sessions (session_id, user_id, pass_id)
    values (v_sid, v_uid, v_pass.id);

    -- The session's own IP is that of Boardmate's server (Vercel): remembered
    -- for good, so it stays unblockable once this session is gone — only when
    -- both IPs are known (and differ, checked above). In its own
    -- subtransaction: a failure here must never refuse a friend's sign-in.
    if v_sess_host is not null and v_pass_host is not null then
      begin
        insert into public.server_ips_seen (ip, last_seen_at)
        values (v_sess.ip, now())
        on conflict (ip) do update set last_seen_at = excluded.last_seen_at;
      exception when others then
        raise warning 'login_gate: server IP not remembered: %', sqlerrm;
      end;
    end if;

    -- The journal carries what Vercel saw of the friend (the pass), not the
    -- session's IP, which is Vercel's own.
    insert into public.account_events (
      user_id, kind, ip, country, city, user_agent, session_id
    )
    values (
      v_uid, 'login', v_pass.ip, v_pass.country, v_pass.city,
      v_pass.user_agent, v_sid
    );

    -- The session goes through, so this transaction commits: a plain insert.
    if v_pass.country is not null and v_pass.country is distinct from 'FR' then
      insert into public.security_incidents (
        kind, user_id, email, ip, country, city, user_agent, auth_method,
        session_id
      )
      values (
        'foreign_login', v_uid, v_email, v_pass.ip, v_pass.country,
        v_pass.city, v_pass.user_agent, v_method, v_sid
      );
    end if;

    return jsonb_build_object('claims', event->'claims');
  end if;

  -- 4. Anything else came from outside the app.
  begin
    perform public.write_incident_autonomously(
      v_incident || jsonb_build_object('kind', 'out_of_app_login')
    );
  exception when others then
    raise warning 'login_gate: incident not recorded: %', sqlerrm;
  end;

  return c_refusal;
end;
$$;

-- The yearly purge, as before, plus the server IPs not seen for a year and
-- the IP blocks that ended more than a year ago (kept that long as history).
create or replace function public.purge_security_history()
returns void
language plpgsql
security definer
set search_path to ''
as $$
begin
  if public.is_connector_call() then
    raise exception 'connector' using errcode = 'BMMCP';
  end if;

  delete from public.account_events
  where occurred_at < now() - interval '1 year';

  delete from public.security_incidents
  where occurred_at < now() - interval '1 year';

  delete from public.login_passes
  where created_at < now() - interval '1 year';

  delete from public.app_refusals
  where occurred_at < now() - interval '1 year';

  delete from public.server_ips_seen
  where last_seen_at < now() - interval '1 year';

  delete from public.blocked_ips
  where until < now() - interval '1 year';

  delete from public.approved_sessions a
  where not exists (select 1 from auth.sessions s where s.id = a.session_id);
end;
$$;
