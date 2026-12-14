-- « Mon compte » › Journal: what happened on the account, read back by the
-- account itself.
--
-- `login` is written by the `login_gate` hook and `account_blocked` by the
-- incident reaction (20261213130000, 20261213140000). This migration adds the
-- account's own actions: an address change, a device signed out, a Claude
-- connection added or cut off — each written where it happens, in the same
-- transaction, so an event exists exactly when the change does.
--
-- The lot-1 functions below are recreated verbatim from their latest
-- definition (20261210120000_account_sessions, 20261210130000_account_mcp_
-- connections, 20261207130000_mcp_oauth_store) plus the journal insert.

-- ---------------------------------------------------------------------------
-- Address change
-- ---------------------------------------------------------------------------

-- GoTrue moves the address itself (once both codes are verified, or by the
-- admin API), so the event can only come from a trigger on `auth.users`. It
-- must never make that update fail: a plain insert, no network, no raise.
-- GoTrue rewrites every column on each update, hence the WHEN clause: only a
-- real change of address counts.
create or replace function public.log_email_changed()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  insert into public.account_events (user_id, kind, detail)
  values (
    new.id,
    'email_changed',
    jsonb_build_object('from', old.email, 'to', new.email)
  );

  return null;
end;
$$;

revoke all on function public.log_email_changed() from public, anon, authenticated;

create or replace trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row
  when (old.email is distinct from new.email)
  execute function public.log_email_changed();

-- ---------------------------------------------------------------------------
-- Device signed out by the account itself
-- ---------------------------------------------------------------------------

-- Signs out one of the account's other sessions. Another account's session and
-- an unknown one answer the same way (BMNOF), so ids cannot be probed.
-- The journal keeps the signed-out device's user agent, so it can say which
-- one it was.
create or replace function public.revoke_my_session(p_session uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_user_agent text;
begin
  if public.is_connector_call() then
    raise exception 'connector' using errcode = 'BMMCP';
  end if;

  -- Signing out the session in use is the sign-out button's job, not this.
  if p_session = nullif((select auth.jwt()) ->> 'session_id', '')::uuid then
    raise exception 'current session' using errcode = 'BMCUR';
  end if;

  delete from auth.sessions
  where id = p_session and user_id = (select auth.uid())
  returning user_agent into v_user_agent;

  if not found then
    raise exception 'session not found' using errcode = 'BMNOF';
  end if;

  insert into public.account_events (
    user_id, kind, user_agent, session_id, detail
  )
  values (
    (select auth.uid()), 'session_revoked', v_user_agent, p_session,
    jsonb_build_object('by', 'self')
  );
end;
$$;

revoke all on function public.revoke_my_session(uuid) from public, anon;
grant execute on function public.revoke_my_session(uuid) to authenticated;

-- « Déconnecter tous les autres appareils »: signs out every session of the
-- account but the one in use, and journals each device like
-- `revoke_my_session`. Replaces GoTrue's `signOut({ scope: 'others' })`, which
-- cannot write to the journal. Returns how many sessions were closed. Without
-- a session id in the token there is no « current » to keep: nothing is closed.
create or replace function public.revoke_my_other_sessions()
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_current uuid := nullif((select auth.jwt()) ->> 'session_id', '')::uuid;
  v_count integer;
begin
  if public.is_connector_call() then
    raise exception 'connector' using errcode = 'BMMCP';
  end if;

  with closed as (
    delete from auth.sessions
    where user_id = (select auth.uid()) and id <> v_current
    returning id, user_id, user_agent
  )
  insert into public.account_events (
    user_id, kind, user_agent, session_id, detail
  )
  select c.user_id, 'session_revoked', c.user_agent, c.id,
         jsonb_build_object('by', 'self')
  from closed c;
  get diagnostics v_count = row_count;

  return v_count;
end;
$$;

revoke all on function public.revoke_my_other_sessions() from public, anon;
grant execute on function public.revoke_my_other_sessions() to authenticated;

-- ---------------------------------------------------------------------------
-- Claude connection cut off
-- ---------------------------------------------------------------------------

-- Cuts one consent off: every token of the family stops resolving. Another
-- account's family and an unknown one answer the same way (BMNOF), so ids
-- cannot be probed. A family already cut off is not journalled twice.
create or replace function public.revoke_my_mcp_connection(p_family uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $$
begin
  if public.is_connector_call() then
    raise exception 'connector' using errcode = 'BMMCP';
  end if;

  if not exists (
    select 1
    from public.mcp_tokens
    where family = p_family and user_id = (select auth.uid())
  ) then
    raise exception 'connection not found' using errcode = 'BMNOF';
  end if;

  update public.mcp_tokens
  set revoked_at = now()
  where family = p_family
    and user_id = (select auth.uid())
    and revoked_at is null;

  if found then
    insert into public.account_events (user_id, kind)
    values ((select auth.uid()), 'mcp_revoked');
  end if;
end;
$$;

revoke all on function public.revoke_my_mcp_connection(uuid) from public, anon;
grant execute on function public.revoke_my_mcp_connection(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Claude connection added
-- ---------------------------------------------------------------------------

/**
 * Trades a code for a token pair, once. The atomic update is what settles two
 * simultaneous trades: the second finds `used_at` already set. Any failure is
 * `invalid_grant`, and rolls the update back — a wrong verifier does not burn
 * the code.
 *
 * A traded code is a new consent — the first token of a family — so it is
 * journalled here; `mcp_refresh` only rotates within a family and writes
 * nothing.
 */
create or replace function public.mcp_exchange_code(
  p_code text,
  p_verifier text,
  p_client_id uuid,
  p_redirect_uri text
)
returns table (access_token text, refresh_token text, expires_in int)
language plpgsql
volatile
security definer
set search_path to 'public', 'extensions', 'pg_temp'
as $$
declare
  v_code public.mcp_codes;
begin
  update public.mcp_codes
  set used_at = now()
  where hash = public.mcp_hash(p_code)
    and used_at is null
    and expires_at > now()
  returning * into v_code;

  if v_code.hash is null
    or v_code.client_id is distinct from p_client_id
    or v_code.redirect_uri is distinct from p_redirect_uri
    or translate(rtrim(encode(extensions.digest(p_verifier, 'sha256'), 'base64'), '='), '+/', '-_')
      is distinct from v_code.code_challenge
  then
    raise exception 'invalid_grant';
  end if;

  insert into public.account_events (user_id, kind)
  values (v_code.user_id, 'mcp_connected');

  return query
  select * from public.mcp_new_tokens(gen_random_uuid(), v_code.client_id, v_code.user_id);
end;
$$;

revoke execute on function public.mcp_exchange_code(text, text, uuid, text) from public, authenticated;
grant execute on function public.mcp_exchange_code(text, text, uuid, text) to anon;

-- ---------------------------------------------------------------------------
-- The account reads its journal
-- ---------------------------------------------------------------------------

comment on column public.account_events.detail is
  'Extra facts about the event (who acted, old and new address…). Never an IP: the account holder reads detail through my_account_events, which shows no address; IPs go in the ip column only (my_account_events also strips an ip key, as a safety net).';

-- The caller's own events, most recent first, at most `p_limit` (capped at
-- 500). Never the IP: country and city are enough for the account holder;
-- only the owner's pages show addresses — not even one slipped into
-- `detail`. Refuses the connector token first — the account's security
-- history is not data to hand Claude.
create or replace function public.my_account_events(p_limit integer default 100)
returns table (
  id bigint,
  occurred_at timestamptz,
  kind text,
  country text,
  city text,
  user_agent text,
  detail jsonb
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

  return query
    select e.id, e.occurred_at, e.kind, e.country, e.city, e.user_agent,
           e.detail - 'ip'
    from public.account_events e
    where e.user_id = (select auth.uid())
    order by e.occurred_at desc, e.id desc
    limit least(greatest(coalesce(p_limit, 100), 0), 500);
end;
$$;

revoke all on function public.my_account_events(integer) from public, anon;
grant execute on function public.my_account_events(integer) to authenticated;
