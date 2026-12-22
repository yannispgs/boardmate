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

-- Writes one incident on its own connection, so it survives the refusal that
-- rolls the hook's transaction back. `p_row` holds the incident's columns.
--
-- dblink lets a non-superuser connect only if the password is actually used,
-- and the loopback is `trust`: it fails there (2F003). On hosted Supabase the
-- hook runs on GoTrue's local connection, whose server address is the
-- loopback (found on dev on 2026-12-21, ruling R33), so the host comes from
-- Vault's `incident_writer_host` (`db.<ref>.supabase.co`, set per project).
-- Without it, the server's own address: on the local stack GoTrue reaches the
-- database over the docker network. A loopback, or no address at all, is
-- refused before any try. `connect_timeout` bounds the wait: a hung
-- connection must not stall sign-ins.
create or replace function public.write_incident_autonomously(p_row jsonb)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_password text;
  v_host text;
  v_addr inet;
  v_conn text;
begin
  select ds.decrypted_secret into v_password
  from vault.decrypted_secrets ds
  where ds.name = 'incident_writer_password';

  if v_password is null then
    raise exception 'incident_writer_password missing from Vault';
  end if;

  select nullif(btrim(ds.decrypted_secret), '') into v_host
  from vault.decrypted_secrets ds
  where ds.name = 'incident_writer_host';

  v_host := coalesce(v_host, host(inet_server_addr()));

  -- An address is judged as an address, whatever its spelling
  -- (`0:0:0:0:0:0:0:1`, `::ffff:7f00:1`, `127.0.0.0/8`); a name only for
  -- `localhost`. Refused: the loopback and the unspecified address, which
  -- reaches the loopback too.
  begin
    v_addr := v_host::inet;
  exception when others then
    v_addr := null;
  end;

  if v_host is null
    or lower(v_host) = 'localhost'
    or v_addr <<= inet '127.0.0.0/8'
    or v_addr <<= inet '::1/128'
    or v_addr <<= inet '::ffff:127.0.0.0/104'
    or v_addr <<= inet '0.0.0.0/32'
    or v_addr <<= inet '::/128'
    or v_addr <<= inet '::ffff:0.0.0.0/128'
  then
    raise exception 'incident writer host unusable: %', coalesce(v_host, 'none');
  end if;

  -- libpq conninfo quoting: single quotes, with `\` and `'` escaped.
  v_conn := format(
    'host=''%s'' dbname=postgres user=bm_incident_writer connect_timeout=2 password=''%s''',
    replace(replace(v_host, '\', '\\'), '''', '\'''),
    replace(replace(v_password, '\', '\\'), '''', '\''')
  );

  perform extensions.dblink_exec(
    v_conn,
    format(
      'insert into public.security_incidents '
      '(kind, user_id, email, ip, country, city, user_agent, auth_method, session_id, ip_verified) '
      'values (%L, %L, %L, %L, %L, %L, %L, %L, %L, %L)',
      p_row->>'kind',
      p_row->>'user_id',
      p_row->>'email',
      p_row->>'ip',
      p_row->>'country',
      p_row->>'city',
      p_row->>'user_agent',
      p_row->>'auth_method',
      p_row->>'session_id',
      coalesce(p_row->>'ip_verified', 'false')
    )
  );
end;
$$;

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
  v_email_change boolean;
  v_kinds text[];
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

  -- 2. A pass from the app: the latest live one of the kind this sign-in is
  -- (ruling R32); a pass of another kind is no pass. GoTrue tells the hook
  -- "otp" for an ordinary code and for an address change's completing code
  -- alike (measured on 2026-12-21): the latter is known by the address change
  -- journaled in this very transaction (`now()` is its start) by the trigger
  -- on `auth.users`, which runs in GoTrue's verify before the session is
  -- issued. `for update` makes two concurrent sign-ins wait on each other, so
  -- only one consumes it.
  v_email_change := v_method = 'otp' and exists (
    select 1 from public.account_events e
    where e.user_id = v_uid
      and e.kind = 'email_changed'
      and e.occurred_at = now()
  );
  v_kinds := case
    when v_email_change then array['email_change']
    when v_method = 'otp' then array['otp']
    when v_method = 'magiclink' then array['link']
    -- Passwords exist only for the tests' accounts.
    when v_method = 'password' then array['test']
    else array[]::text[]
  end;

  select * into v_pass
  from public.login_passes p
  where p.user_id = v_uid
    and p.consumed_at is null
    and p.expires_at > now()
    and p.via = any(v_kinds)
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
    if not v_email_change then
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
