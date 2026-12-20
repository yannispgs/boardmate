-- Login gate, account journal and security incidents: the schema.
--
-- A later `custom_access_token` hook (`public.login_gate`) refuses any session
-- Supabase is about to issue unless Boardmate's server deposited a login pass
-- for that account just before. The pass is deposited through an RPC anyone
-- can call — the server holds no service_role key — so the RPC demands the
-- server secret, whose SHA-256 alone lives in Vault.
--
-- Every table here is private: RLS on and no grant to `anon`/`authenticated`.
-- Each read or write goes through a SECURITY DEFINER function that does one
-- job, so the tables themselves are never reachable through PostgREST.

-- `dblink` lets the hook record an incident on a separate connection, which
-- survives the hook's refusal rolling back GoTrue's transaction; `pg_cron`
-- runs the deferred reaction to incidents; `pg_net` calls the notification
-- route. Installed now so later migrations can rely on them.
create extension if not exists dblink with schema extensions;
-- pg_cron ends up in `pg_catalog` whatever is asked: its control file pins it.
create extension if not exists pg_cron with schema extensions;
create extension if not exists pg_net with schema extensions;

-- ---------------------------------------------------------------------------
-- Owner
-- ---------------------------------------------------------------------------

-- The one account that sees every connection and incident. Kept apart from
-- roles on purpose: no administrator can grant it from the app. `singleton`
-- (unique, always true) makes a second row impossible.
create table public.app_owner (
  user_id uuid primary key references auth.users on delete cascade,
  singleton boolean not null default true unique check (singleton)
);

-- ---------------------------------------------------------------------------
-- Login passes and approved sessions
-- ---------------------------------------------------------------------------

-- A pass is single-use and short-lived: the hook consumes it for the session
-- it approves. It carries what Vercel knows of the friend (IP, place, device),
-- which Supabase cannot see — the session it opens carries Vercel's own IP.
create table public.login_passes (
  id bigserial primary key,
  user_id uuid not null,
  via text not null check (via in ('otp', 'link', 'email_change', 'test')),
  ip inet,
  country text,
  city text,
  user_agent text,
  created_at timestamptz default now(),
  expires_at timestamptz not null,
  consumed_at timestamptz,
  session_id uuid
);

create index login_passes_user_open_idx
  on public.login_passes (user_id, expires_at)
  where consumed_at is null;

-- Sessions the hook let through. A refresh of one of them is accepted without
-- a new pass. `pass_id` null: a session opened before the gate went live.
create table public.approved_sessions (
  session_id uuid primary key,
  user_id uuid not null,
  -- Set null when the pass is purged (one year on): the session stays approved.
  pass_id bigint references public.login_passes on delete set null,
  approved_at timestamptz default now()
);

create index approved_sessions_pass_idx on public.approved_sessions (pass_id);
create index approved_sessions_user_idx on public.approved_sessions (user_id);

-- ---------------------------------------------------------------------------
-- Account journal, incidents, refusals, blocked IPs
-- ---------------------------------------------------------------------------

create table public.account_events (
  id bigserial primary key,
  user_id uuid not null,
  occurred_at timestamptz default now(),
  kind text check (kind in (
    'login',
    'email_changed',
    'session_revoked',
    'mcp_connected',
    'mcp_revoked',
    'account_blocked',
    'account_unblocked'
  )),
  ip inet,
  country text,
  city text,
  user_agent text,
  session_id uuid,
  detail jsonb not null default '{}'
);

create index account_events_user_idx
  on public.account_events (user_id, occurred_at desc);

-- No foreign key to `auth.users`: an incident must outlive the account it
-- targeted, and may name an address no account has.
create table public.security_incidents (
  id bigserial primary key,
  occurred_at timestamptz default now(),
  kind text check (kind in (
    'out_of_app_login',
    'blocked_ip_login',
    'foreign_login',
    'internal_refusal'
  )),
  user_id uuid,
  email text,
  ip inet,
  country text,
  city text,
  user_agent text,
  auth_method text,
  session_id uuid,
  actions_taken text[] not null default '{}',
  processed_at timestamptz,
  notified_at timestamptz,
  handled_at timestamptz,
  handled_by uuid,
  -- Whether `ip` is one the app's server saw (a pass's), or only the one the
  -- caller declared: a session's IP comes from the `X-Forwarded-For` the
  -- caller sent to GoTrue. Nothing automatic acts on a declared IP.
  ip_verified boolean not null default false
);

create index security_incidents_occurred_idx
  on public.security_incidents (occurred_at desc);

-- The app's own report that Supabase refused a sign-in it asked for: matched
-- later against the incident, which then becomes an internal refusal (alert
-- only) instead of blocking a friend and Vercel's IP.
create table public.app_refusals (
  id bigserial primary key,
  user_id uuid not null,
  occurred_at timestamptz default now()
);

create index app_refusals_user_idx
  on public.app_refusals (user_id, occurred_at);

create table public.blocked_ips (
  ip inet primary key,
  blocked_at timestamptz default now(),
  until timestamptz,
  reason text not null,
  incident_id bigint references public.security_incidents on delete set null,
  blocked_by uuid
);

create index blocked_ips_incident_idx on public.blocked_ips (incident_id);

-- Supabase's default privileges grant every new public table to `anon` and
-- `authenticated`; take that back, and turn RLS on (with no policy) as a second
-- lock. `service_role` keeps its grant, for the tests' setup only.
alter table public.app_owner enable row level security;
alter table public.login_passes enable row level security;
alter table public.approved_sessions enable row level security;
alter table public.account_events enable row level security;
alter table public.security_incidents enable row level security;
alter table public.app_refusals enable row level security;
alter table public.blocked_ips enable row level security;

revoke all on table
  public.app_owner,
  public.login_passes,
  public.approved_sessions,
  public.account_events,
  public.security_incidents,
  public.app_refusals,
  public.blocked_ips
from anon, authenticated;

revoke all on sequence
  public.login_passes_id_seq,
  public.account_events_id_seq,
  public.security_incidents_id_seq,
  public.app_refusals_id_seq
from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------------

-- Refuses the connector's token like every RPC of « Mon compte »: Claude only
-- reads the app, never its security surface.
create or replace function public.is_owner()
returns boolean
language plpgsql
stable
security definer
set search_path to ''
as $$
begin
  if public.is_connector_call() then
    raise exception 'connector' using errcode = 'BMMCP';
  end if;

  return exists (
    select 1 from public.app_owner where user_id = (select auth.uid())
  );
end;
$$;

-- Where sessions opened by the app come from: Supabase records the IP of the
-- caller of `/auth/v1/verify`, which for a pass-approved session is Vercel.
-- Used to make sure those IPs can never be blocked.
create or replace function public.server_ips()
returns setof inet
language sql
stable
security definer
set search_path to ''
as $$
  select distinct s.ip
  from auth.sessions s
  join public.approved_sessions a on a.session_id = s.id
  where a.pass_id is not null
    and s.ip is not null;
$$;

create or replace function public.is_ip_blocked(p_ip inet)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select exists (
    select 1
    from public.blocked_ips b
    where b.ip = p_ip
      and (b.until is null or b.until > now())
  );
$$;

-- Only Boardmate's server knows the secret; Vault keeps its SHA-256 alone, so
-- reading the database never yields it. No secret in Vault means nothing is
-- accepted: a forgotten setup fails closed.
create or replace function public.check_server_secret(p_secret text)
returns void
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_expected text;
begin
  select ds.decrypted_secret into v_expected
  from vault.decrypted_secrets ds
  where ds.name = 'login_pass_secret_sha256';

  if v_expected is null
     or p_secret is null
     or encode(extensions.digest(p_secret, 'sha256'), 'hex') <> v_expected then
    raise exception 'secret' using errcode = '42501';
  end if;
end;
$$;

-- The account a sign-in is for: by the PKCE code of an e-mail link when the
-- server has one (the address is not known then), else by the address. SSO
-- accounts may share an address with a regular one and never sign in by code,
-- so they are left out.
--
-- A code is dead once GoTrue's flow lifetime has run out; that lifetime runs
-- from when the code was issued — the click on the link, which may come up to
-- an hour after the link was asked for — not from the flow's creation. Aged
-- from creation, a link read a quarter of an hour late found no account, got
-- no pass, and the friend's sign-in was refused as out-of-app (account banned).
-- Ten minutes from the click is twice GoTrue's 5-minute exchange window:
-- GoTrue stays the judge of expiry, this only bounds which rows are read.
create or replace function public.login_account_of(
  p_email text,
  p_auth_code text
)
returns uuid
language sql
stable
security definer
set search_path to ''
as $$
  select case
    when p_auth_code is not null then (
      select f.user_id
      from auth.flow_state f
      where f.auth_code = p_auth_code
        and coalesce(f.auth_code_issued_at, f.created_at)
            > now() - interval '10 minutes'
      limit 1
    )
    else (
      select u.id
      from auth.users u
      where lower(u.email) = lower(p_email)
        and u.is_sso_user = false
      limit 1
    )
  end;
$$;

-- Deposited by the server just before each call that opens a session. Answers
-- 'blocked_ip' (no pass) or 'unknown' (no account, nothing stored) so the
-- server can react; neither reaches the visitor as such.
create or replace function public.issue_login_pass(
  p_secret text,
  p_via text,
  p_email text,
  p_auth_code text,
  p_ip inet,
  p_country text,
  p_city text,
  p_user_agent text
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

  if p_ip is not null and public.is_ip_blocked(p_ip) then
    return 'blocked_ip';
  end if;

  v_user := public.login_account_of(p_email, p_auth_code);
  if v_user is null then
    return 'unknown';
  end if;

  insert into public.login_passes (
    user_id, via, ip, country, city, user_agent, created_at, expires_at
  )
  values (
    v_user, p_via, p_ip, p_country, p_city, p_user_agent,
    now(), now() + interval '60 seconds'
  );

  return 'ok';
end;
$$;

-- The code (or link) the pass was deposited for failed: the pass dies with it.
-- Left alive, it would let the right code through for its remaining seconds
-- from anywhere — straight to Supabase from another network included, which
-- the gate cannot tell from the app. Only the passes deposited from the same
-- visitor IP go: another device of the account signing in at the same moment
-- keeps its own. Marked consumed without a session, kept as history.
create or replace function public.revoke_login_pass(
  p_secret text,
  p_email text,
  p_auth_code text,
  p_ip inet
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

  v_user := public.login_account_of(p_email, p_auth_code);
  if v_user is null then
    return;
  end if;

  update public.login_passes p
  set consumed_at = now()
  where p.user_id = v_user
    and p.consumed_at is null
    and p.expires_at > now()
    and p.ip is not distinct from p_ip;
end;
$$;

-- The server saw Supabase refuse a sign-in it asked for. Silent when the
-- account is not found: the caller has nothing to do about it.
create or replace function public.report_app_refusal(
  p_secret text,
  p_email text,
  p_auth_code text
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

  v_user := public.login_account_of(p_email, p_auth_code);
  if v_user is not null then
    insert into public.app_refusals (user_id) values (v_user);
  end if;
end;
$$;

-- For the server's proxy, which turns blocked IPs away from every page.
create or replace function public.is_ip_blocked_for_server(
  p_secret text,
  p_ip inet
)
returns boolean
language plpgsql
stable
security definer
set search_path to ''
as $$
begin
  if public.is_connector_call() then
    raise exception 'connector' using errcode = 'BMMCP';
  end if;

  perform public.check_server_secret(p_secret);

  return public.is_ip_blocked(p_ip);
end;
$$;

-- dblink's functions stay executable by PUBLIC (all but `dblink_connect_u`,
-- which has no PUBLIC grant): that grant is `supabase_admin`'s, and `postgres`
-- (which runs migrations) cannot take it back. It is harmless: dblink lets
-- no role but a superuser connect without a password, and the only password
-- it will ever use (the incident writer's)
-- sits in Vault, out of reach of `anon` and `authenticated`.

-- Internal helpers: callable only from the functions above (and the hook).
revoke execute on function public.server_ips() from public, anon, authenticated;
revoke execute on function public.is_ip_blocked(inet) from public, anon, authenticated;
revoke execute on function public.check_server_secret(text) from public, anon, authenticated;
revoke execute on function public.login_account_of(text, text) from public, anon, authenticated;

revoke execute on function public.is_owner() from public, anon;
grant execute on function public.is_owner() to authenticated;

-- The server calls these without a signed-in user; the secret is the lock.
revoke execute on function public.issue_login_pass(text, text, text, text, inet, text, text, text) from public;
revoke execute on function public.revoke_login_pass(text, text, text, inet) from public;
revoke execute on function public.report_app_refusal(text, text, text) from public;
revoke execute on function public.is_ip_blocked_for_server(text, inet) from public;
grant execute on function public.issue_login_pass(text, text, text, text, inet, text, text, text) to anon, authenticated;
grant execute on function public.revoke_login_pass(text, text, text, inet) to anon, authenticated;
grant execute on function public.report_app_refusal(text, text, text) to anon, authenticated;
grant execute on function public.is_ip_blocked_for_server(text, inet) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Bootstrap
-- ---------------------------------------------------------------------------

-- Guarded lookup, like the admin role's bootstrap: nothing happens locally or
-- in CI, where this account does not exist.
insert into public.app_owner (user_id)
select id from auth.users where email = 'ysinaynp34@gmail.com'
on conflict do nothing;

-- Sessions already open when the gate goes live are approved by the hook's
-- migration (`public.approve_existing_sessions()`), next to the hook itself.
