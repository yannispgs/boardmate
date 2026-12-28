-- An account's address changes once both of its codes are verified together.
--
-- « Mon compte » verifies the current address's code, retires it, deposits an
-- `email_change` login pass naming the new address, then verifies the new
-- address's code, which uses the pass. The rule is held on `auth.users` itself,
-- so it is the same for every writer: an address changes by using up a live
-- pass of that account for that address.
--
-- By hand, the owner deposits the pass and changes the address in one
-- transaction (`docs/CONVENTIONS.md` §4).

-- ---------------------------------------------------------------------------
-- The current address's code, once verified
-- ---------------------------------------------------------------------------

-- Is a code still awaited from the account's current address?
create function public.current_address_code_awaited(p_user_id uuid)
returns boolean
language sql
stable
set search_path to ''
as $$
  select exists (
    select 1 from auth.one_time_tokens t
    where t.user_id = p_user_id
      and t.token_type = 'email_change_token_current'
  );
$$;

revoke all on function public.current_address_code_awaited(uuid)
  from public, anon, authenticated, service_role;

-- A verified code has served: the app retires it, then deposits the pass. The
-- account's row first, then its tokens: the order Supabase Auth takes them in
-- when it changes an address.
create function public.retire_current_address_code(
  p_secret text,
  p_email text
)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_user uuid;
begin
  if public.is_connector_call() then
    raise exception 'connector' using errcode = 'BMMCP';
  end if;

  perform public.check_server_secret(p_secret);

  v_user := public.login_account_of(p_email, null);

  update auth.users set email_change_token_current = '' where id = v_user;
  delete from auth.one_time_tokens t
  where t.user_id = v_user and t.token_type = 'email_change_token_current';
end;
$$;

revoke execute on function public.retire_current_address_code(text, text) from public;
grant execute on function public.retire_current_address_code(text, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- The address and the send a pass is for
-- ---------------------------------------------------------------------------

-- Only an `email_change` pass has them: the new address, always, and the date of
-- the send whose codes are verified (`email_change_sent_at`). A change made by
-- hand has the account's own, which may be null.
alter table public.login_passes
  add column new_email text,
  add column change_sent_at timestamptz;

-- Recreated from 20261213120000_login_gate_schema plus `p_new_email`, the
-- address the change goes to, and `p_change_sent_at`, the date of the send the
-- caller read before it verified the current address's code. New arguments are
-- a new signature, hence the drop; the grants are the same as before.
drop function public.issue_login_pass(text, text, text, text, inet, text, text, text);

create function public.issue_login_pass(
  p_secret text,
  p_via text,
  p_email text,
  p_auth_code text,
  p_ip inet,
  p_country text,
  p_city text,
  p_user_agent text,
  p_new_email text default null,
  p_change_sent_at timestamptz default null
)
returns text
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_user uuid;
begin
  if public.is_connector_call() then
    raise exception 'connector' using errcode = 'BMMCP';
  end if;

  perform public.check_server_secret(p_secret);

  if p_via = 'email_change'
    and (coalesce(btrim(p_new_email), '') = '' or p_change_sent_at is null)
  then
    raise exception 'an email_change pass names the new address and the send'
      using errcode = 'invalid_parameter_value';
  end if;

  if p_ip is not null and public.is_ip_blocked(p_ip) then
    return 'blocked_ip';
  end if;

  v_user := public.login_account_of(p_email, p_auth_code);
  if v_user is null then
    return 'unknown';
  end if;

  if p_via = 'email_change' and public.current_address_code_awaited(v_user) then
    raise exception 'the current address''s code is not retired'
      using errcode = 'object_not_in_prerequisite_state';
  end if;

  -- `clock_timestamp()`: the instant of the deposit.
  insert into public.login_passes (
    user_id, via, ip, country, city, user_agent, created_at, expires_at,
    new_email, change_sent_at
  )
  values (
    v_user, p_via, p_ip, p_country, p_city, p_user_agent,
    clock_timestamp(), clock_timestamp() + interval '60 seconds',
    case when p_via = 'email_change' then btrim(p_new_email) end,
    case when p_via = 'email_change' then p_change_sent_at end
  );

  return 'ok';
end;
$$;

revoke execute on function public.issue_login_pass(text, text, text, text, inet, text, text, text, text, timestamptz) from public;
grant execute on function public.issue_login_pass(text, text, text, text, inet, text, text, text, text, timestamptz) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- An address changes with its pass
-- ---------------------------------------------------------------------------

-- Runs before the row is written, in the transaction of whoever writes it: a
-- refusal leaves nothing changed. The pass is the one deposited for this
-- change.
--
-- Supabase Auth's client is told of an internal error (`isAddressChangeRefusal`,
-- src/lib/auth/gate-refusal.ts). The refusal of a requested change is recorded,
-- as the gate does for a sign-in; that of an address written directly (admin
-- API, dashboard, SQL) is not.
create or replace function public.require_email_change_pass()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_pass_id bigint;
begin
  select p.id into v_pass_id
  from public.login_passes p
  where p.user_id = new.id
    and p.via = 'email_change'
    and p.consumed_at is null
    and p.created_at <= now()
    and p.expires_at > now()
    and lower(p.new_email) = lower(new.email)
    -- The pass belongs to this send.
    and p.change_sent_at is not distinct from old.email_change_sent_at
    and not public.current_address_code_awaited(new.id)
  order by p.created_at desc, p.id desc
  limit 1
  for update;

  if found then
    -- `login_gate` puts the session on it, when the change opens one.
    update public.login_passes set consumed_at = now() where id = v_pass_id;

    return new;
  end if;

  if new.email_change is distinct from old.email_change
    and lower(old.email_change) = lower(new.email)
  then
    begin
      perform public.write_incident_autonomously(
        jsonb_build_object(
          'kind', 'out_of_app_login',
          'user_id', old.id,
          'email', old.email,
          'auth_method', 'email_change'
        )
      );
    exception when others then
      -- The refusal matters more than its trace: still refuse.
      raise warning 'require_email_change_pass: incident not recorded: %', sqlerrm;
    end;
  end if;

  raise exception 'Connexion refusée' using errcode = 'PT403';
end;
$$;

revoke all on function public.require_email_change_pass()
  from public, anon, authenticated, service_role;

-- Every write of the row, not only those naming the column: Supabase Auth
-- rewrites it often, so the WHEN clause keeps what really changes the address.
-- Creating an account or confirming its address changes none. Supabase Auth's
-- soft deletion scrambles the address as it marks the account deleted: left
-- alone.
create trigger require_email_change_pass
  before update on auth.users
  for each row
  when (
    old.email is distinct from new.email
    and not (old.deleted_at is null and new.deleted_at is not null)
  )
  execute function public.require_email_change_pass();

-- ---------------------------------------------------------------------------
-- The gate and the pass the trigger consumed
-- ---------------------------------------------------------------------------

-- Recreated verbatim from 20261213190000_login_gate_client_ip, except where it
-- looks for an address change's pass. Grants are kept by `create or replace`.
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

  -- An address change's pass is already consumed here, by the trigger that let
  -- the address change (`require_email_change_pass`), in this very transaction:
  -- found by that instant and by the session it does not have yet.
  select * into v_pass
  from public.login_passes p
  where p.user_id = v_uid
    and case
      when v_email_change
        then p.consumed_at = now() and p.session_id is null
      else p.consumed_at is null and p.expires_at > now()
    end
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

notify pgrst, 'reload schema';
