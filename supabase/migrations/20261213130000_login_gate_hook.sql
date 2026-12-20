-- Login gate: the `custom_access_token` hook.
--
-- GoTrue calls `public.login_gate` each time it is about to issue a token
-- (sign-in, refresh, e-mail change) and refuses the session when the hook
-- answers an error. The hook lets a session through only if it was approved
-- before (a refresh) or if Boardmate's server deposited a login pass for the
-- account just before (`public.issue_login_pass`). Everything else — a
-- password or code used straight against `/auth/v1`, outside the app — is
-- refused and recorded as a security incident. No exception, not even per
-- method or environment: the tests deposit passes like the app does.
--
-- Privilege model: `login_gate` is SECURITY DEFINER, owned by `postgres` (like
-- every function of this batch), so it reads and writes the private tables
-- through its own fixed code, and RLS (on, with no policy) keeps them shut to
-- everyone else. GoTrue's role, `supabase_auth_admin`, therefore gets only
-- `usage` on the schema and `execute` on `login_gate`. This deliberately
-- departs from the plan's grant list (select/insert/update on the gate's
-- tables): least privilege. Those grants would serve no code path — the hook
-- runs as its owner — and, without a policy and without BYPASSRLS, they would
-- grant nothing anyway; they would only widen what GoTrue's role could do the
-- day someone adds a policy.
--
-- A refusal makes GoTrue roll its transaction back, the hook's writes with it.
-- The incident of a refusal is therefore written on a separate connection, by
-- `dblink`, as a dedicated role that may only insert incidents.

-- ---------------------------------------------------------------------------
-- The incident writer
-- ---------------------------------------------------------------------------

-- Roles are cluster-wide and outlive `supabase db reset`: create it once. Its
-- password is set outside migrations (seed locally, by hand on dev / prod) and
-- kept in Vault as `incident_writer_password`.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'bm_incident_writer') then
    create role bm_incident_writer login noinherit;
  end if;
end;
$$;

grant usage on schema public to bm_incident_writer;
-- Per-role trimming of what every role gets by default. `temporary` mostly
-- comes through PUBLIC, which this revoke cannot take back (it would affect
-- every role); it removes any direct grant. The connection limit and the
-- statement timeout bound what a leaked password could do.
revoke temporary on database postgres from bm_incident_writer;
alter role bm_incident_writer connection limit 5;
alter role bm_incident_writer set statement_timeout = '2s';
-- Residual surface, accepted: like any role, the writer may execute the public
-- functions still executable by PUBLIC (none of this batch's internal ones),
-- and `connect` / `temporary` through PUBLIC. Its password lives only in Vault
-- (and the seed, locally), out of reach of `anon` and `authenticated`.
-- Only the columns `write_incident_autonomously` sets: the writer cannot
-- forge what the reaction decides (`actions_taken`, `processed_at`…) nor
-- backdate an incident (`occurred_at`) to slip it past the reaction's delay.
-- The `ip_verified` it sets only changes what the owner reads: nothing
-- automatic acts on it.
grant insert (
  kind, user_id, email, ip, country, city, user_agent, auth_method, session_id,
  ip_verified
) on table public.security_incidents to bm_incident_writer;
grant usage on sequence public.security_incidents_id_seq to bm_incident_writer;

-- RLS stays on for the table: the writer may add rows, never read them.
create policy security_incidents_writer_insert
  on public.security_incidents
  for insert
  to bm_incident_writer
  with check (true);

-- Writes one incident on its own connection, so it survives the refusal that
-- rolls the hook's transaction back. `p_row` holds the incident's columns.
--
-- dblink lets a non-superuser connect only if the password is actually used:
-- the loopback is `trust` in the local pg_hba, so it would fail there (2F003).
-- The server's own address goes through scram, locally (GoTrue reaches the
-- database over TCP) as on hosted Supabase; `localhost` only if it is unknown.
-- `connect_timeout` bounds the wait: a hung connection must not stall sign-ins.
create or replace function public.write_incident_autonomously(p_row jsonb)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_password text;
  v_conn text;
begin
  select ds.decrypted_secret into v_password
  from vault.decrypted_secrets ds
  where ds.name = 'incident_writer_password';

  if v_password is null then
    raise exception 'incident_writer_password missing from Vault';
  end if;

  -- libpq conninfo quoting: single quotes, with `\` and `'` escaped.
  v_conn := format(
    'host=%s dbname=postgres user=bm_incident_writer connect_timeout=2 password=''%s''',
    coalesce(host(inet_server_addr()), 'localhost'),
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

-- ---------------------------------------------------------------------------
-- The hook
-- ---------------------------------------------------------------------------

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
    update public.login_passes
    set consumed_at = now(), session_id = v_sid
    where id = v_pass.id;

    insert into public.approved_sessions (session_id, user_id, pass_id)
    values (v_sid, v_uid, v_pass.id);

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

-- Approves every session open right now, without a pass. Run once below, so
-- nobody is signed out when the gate goes live; idempotent, so a replay (or a
-- test) approves nothing twice.
create or replace function public.approve_existing_sessions()
returns void
language plpgsql
security definer
set search_path to ''
as $$
begin
  if public.is_connector_call() then
    raise exception 'connector' using errcode = 'BMMCP';
  end if;

  insert into public.approved_sessions (session_id, user_id)
  select s.id, s.user_id from auth.sessions s
  on conflict (session_id) do nothing;
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

grant usage on schema public to supabase_auth_admin;

revoke execute on function public.login_gate(jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.login_gate(jsonb) to supabase_auth_admin;

revoke execute on function public.write_incident_autonomously(jsonb)
  from public, anon, authenticated, service_role;

-- `service_role` keeps it: the tests call it, and the deploy procedure replays
-- it right after enabling the hook, to approve sessions opened between this
-- migration and the hook going live.
revoke execute on function public.approve_existing_sessions()
  from public, anon, authenticated;

select public.approve_existing_sessions();
