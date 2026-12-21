-- The gate judges a sign-in by the visitor's IP, never by the server's.
--
-- Through the app, the session is opened by Boardmate's server (Supabase
-- records Vercel's IP) for a visitor elsewhere (the pass records theirs). A
-- block is about a visitor, so the gate checks the CLIENT's IP: the pass's when
-- a live pass exists for the account and carries one, else the session's (a
-- pass without an IP: checked closed). A sign-in without a pass is never
-- judged on its IP: it is refused as out-of-app, whatever it declares. A
-- block on a visitor's IP never touches the server's, and a block put on the
-- server's IP by hand never stops a sign-in through the app: the gate needs no
-- list of server IPs.
--
-- Nothing is learnt about servers either. Remembering « the session's IP, when
-- it differs from the pass's » as a server's let anyone with an account make
-- an IP unblockable for a year: a wrong code in the app from network A (a pass
-- from A), then the right one straight to Supabase from network B within the
-- pass's 60 seconds. `server_ips()` stays the IPs of the pass-approved
-- sessions open now, only to refuse blocking what is plainly the server.
--
-- Same IP on the pass and the session: the visitor got a pass through the
-- app, then signed in straight to Supabase with the mailbox's code: refused as
-- out-of-app. IPv4 addresses are compared without an IPv4-mapped IPv6 prefix
-- (`::ffff:`), whichever side carries it.
--
-- A session's IP is declared, not verified: GoTrue takes it from the
-- `X-Forwarded-For` its caller sends (checked in dev on 2026-12-20). Each
-- incident says which IP it carries (`ip_verified`): the pass's is what the
-- app's server saw, the session's is the caller's word. The reaction never
-- blocks either (ruling R30); the owner may, by hand.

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
  v_has_pass boolean;
  v_client_ip inet;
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
    'session_id', v_sid,
    -- The session's IP: whatever `X-Forwarded-For` the caller sent GoTrue.
    'ip_verified', false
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

  -- 2. A pass from the app: the latest live one. `for update` makes two
  -- concurrent sign-ins wait on each other, so only one consumes it.
  select * into v_pass
  from public.login_passes p
  where p.user_id = v_uid
    and p.consumed_at is null
    and p.expires_at > now()
  order by p.created_at desc, p.id desc
  limit 1
  for update;
  v_has_pass := found;

  -- 3. A blocked visitor, on the app's path only. With a pass, the visitor is
  -- whoever the app saw (the pass's IP): the session's IP is then the
  -- server's own. With a pass whose IP the app could not see, the session's
  -- is the only one known and is checked: at worst a block on the server's IP
  -- refuses. Without a pass the sign-in is refused below as out-of-app,
  -- whatever IP it declares (ruling R31): taken as a block, a forged blocked
  -- IP would make it alert-only and spare the account the reaction.
  v_client_ip := coalesce(v_pass.ip, v_sess.ip);
  if v_has_pass and public.is_ip_blocked(v_client_ip) then
    begin
      perform public.write_incident_autonomously(
        v_incident || jsonb_build_object(
          'kind', 'blocked_ip_login',
          'ip', v_client_ip,
          -- The pass's IP is what the app's server saw.
          'ip_verified', v_has_pass and v_pass.ip is not null
        )
      );
    exception when others then
      -- The refusal matters more than its trace: still refuse.
      raise warning 'login_gate: incident not recorded: %', sqlerrm;
    end;
    return c_refusal;
  end if;

  if v_has_pass then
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

    -- The journal carries what Vercel saw of the friend (the pass), not the
    -- session's IP, which is Vercel's own. Not for an address change: the app
    -- closes the session its code opens at once, which lives on no device;
    -- « Adresse modifiée » is the journal's line for it.
    if v_pass.via is distinct from 'email_change' then
      insert into public.account_events (
        user_id, kind, ip, country, city, user_agent, session_id
      )
      values (
        v_uid, 'login', v_pass.ip, v_pass.country, v_pass.city,
        v_pass.user_agent, v_sid
      );
    end if;

    -- The session goes through, so this transaction commits: a plain insert.
    if v_pass.country is not null and v_pass.country is distinct from 'FR' then
      insert into public.security_incidents (
        kind, user_id, email, ip, country, city, user_agent, auth_method,
        session_id, ip_verified
      )
      values (
        'foreign_login', v_uid, v_email, v_pass.ip, v_pass.country,
        v_pass.city, v_pass.user_agent, v_method, v_sid, v_pass.ip is not null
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

-- The yearly purge, as before, plus the IP blocks that ended more than a year
-- ago (kept that long as history).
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

  delete from public.blocked_ips
  where until < now() - interval '1 year';

  delete from public.approved_sessions a
  where not exists (select 1 from auth.sessions s where s.id = a.session_id);
end;
$$;
