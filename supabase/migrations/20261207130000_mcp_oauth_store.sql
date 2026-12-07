-- Boardmate's own OAuth store for the Claude connector.
--
-- Supabase's OAuth server hands the connector a full Supabase JWT; Boardmate
-- now issues its own opaque tokens instead and keeps them here. Three tables —
-- registered clients, authorisation codes, access/refresh tokens — none of
-- them reachable through PostgREST: every read and write goes through the
-- SECURITY DEFINER functions below, which hold the invariants in one place.
--
-- Codes and tokens are stored only as their SHA-256 (hex); the clear value is
-- returned once, to the caller that asked for it, and never written down.
--
-- Errors carry the OAuth error code as their message (`invalid_grant`,
-- `access_denied`, …) so the routes can hand it back as `{ error }` unchanged.
--
-- Lifetimes: code 60 s (single use), access token 3 600 s, refresh token
-- 30 days, rotated on every use — a refresh token that comes back after its
-- rotation burns its whole family.

create table if not exists public.mcp_clients (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  redirect_uris text[] not null,
  created_at timestamptz not null default now()
);

comment on table public.mcp_clients is
  'OAuth clients registered by the MCP connector (dynamic client registration). Written only by mcp_register_client().';

create table if not exists public.mcp_codes (
  hash text primary key,
  client_id uuid not null references public.mcp_clients (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  redirect_uri text not null,
  code_challenge text not null,
  expires_at timestamptz not null,
  used_at timestamptz
);

comment on table public.mcp_codes is
  'Single-use authorisation codes, stored as SHA-256 hex. Written only by mcp_issue_code() / mcp_exchange_code().';

create table if not exists public.mcp_tokens (
  hash text primary key,
  kind text not null check (kind in ('access', 'refresh')),
  family uuid not null,
  client_id uuid not null references public.mcp_clients (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  expires_at timestamptz not null,
  used_at timestamptz,
  revoked_at timestamptz
);

comment on table public.mcp_tokens is
  'MCP access and refresh tokens, stored as SHA-256 hex. A family is one consent and every token rotated from it.';

create index if not exists mcp_codes_user_id_idx on public.mcp_codes (user_id);
create index if not exists mcp_codes_client_id_idx on public.mcp_codes (client_id);
create index if not exists mcp_tokens_family_idx on public.mcp_tokens (family);
create index if not exists mcp_tokens_user_id_idx on public.mcp_tokens (user_id);
create index if not exists mcp_tokens_client_id_idx on public.mcp_tokens (client_id);

alter table public.mcp_clients enable row level security;
alter table public.mcp_codes enable row level security;
alter table public.mcp_tokens enable row level security;

-- No policy and no privilege: `20260612201714_grant_table_privileges` leaves
-- default privileges behind, so without this revoke the tables would sit on
-- RLS alone.
revoke all on public.mcp_clients from anon, authenticated;
revoke all on public.mcp_codes from anon, authenticated;
revoke all on public.mcp_tokens from anon, authenticated;

/** SHA-256 hex of a code or token — the only form stored. */
create or replace function public.mcp_hash(p_value text)
returns text
language sql
immutable
set search_path to 'public', 'extensions', 'pg_temp'
as $$
  select encode(extensions.digest(p_value, 'sha256'), 'hex');
$$;

/** A fresh secret: the prefix, then 32 random bytes in base64url. */
create or replace function public.mcp_new_secret(p_prefix text)
returns text
language sql
volatile
set search_path to 'public', 'extensions', 'pg_temp'
as $$
  select p_prefix
    || translate(rtrim(encode(extensions.gen_random_bytes(32), 'base64'), '='), '+/', '-_');
$$;

/** Mints an access/refresh pair in a family and returns them in clear. */
create or replace function public.mcp_new_tokens(
  p_family uuid,
  p_client_id uuid,
  p_user_id uuid
)
returns table (access_token text, refresh_token text, expires_in int)
language plpgsql
volatile
set search_path to 'public', 'extensions', 'pg_temp'
as $$
declare
  v_access text := public.mcp_new_secret('bm_at_');
  v_refresh text := public.mcp_new_secret('bm_rt_');
begin
  insert into public.mcp_tokens (hash, kind, family, client_id, user_id, expires_at)
  values
    (public.mcp_hash(v_access), 'access', p_family, p_client_id, p_user_id,
      now() + interval '3600 seconds'),
    (public.mcp_hash(v_refresh), 'refresh', p_family, p_client_id, p_user_id,
      now() + interval '30 days');

  return query select v_access, v_refresh, 3600;
end;
$$;

/**
 * Dynamic client registration. Open to anyone, within limits: a name of 1 to
 * 100 characters, 1 to 5 redirect URIs of at most 500 characters each, in
 * `https:` (or `http:` to localhost / 127.0.0.1 only), without a fragment —
 * and 1 000 clients in all.
 */
create or replace function public.mcp_register_client(
  p_name text,
  p_redirect_uris text[]
)
returns uuid
language plpgsql
volatile
security definer
set search_path to 'public', 'extensions', 'pg_temp'
as $$
declare
  v_id uuid;
begin
  if p_name is null
    or char_length(btrim(p_name)) = 0
    or char_length(p_name) > 100
    or p_redirect_uris is null
    or coalesce(cardinality(p_redirect_uris), 0) not between 1 and 5
    or exists (
      select 1
      from unnest(p_redirect_uris) as u (uri)
      where u.uri is null
        or char_length(u.uri) > 500
        or position('#' in u.uri) > 0
        or u.uri !~ '^(https://[^/?#\s]+|http://(localhost|127\.0\.0\.1)(:[0-9]+)?)([/?][^\s]*)?$'
    )
  then
    raise exception 'invalid_client_metadata';
  end if;

  -- Serialise registrations so the cap holds under concurrency.
  perform pg_advisory_xact_lock(hashtext('public.mcp_register_client'));

  if (select count(*) from public.mcp_clients) >= 1000 then
    raise exception 'too_many_clients';
  end if;

  insert into public.mcp_clients (name, redirect_uris)
  values (p_name, p_redirect_uris)
  returning id into v_id;

  return v_id;
end;
$$;

/** The client's name, if the redirect URI is exactly one of its own. */
create or replace function public.mcp_client(
  p_client_id uuid,
  p_redirect_uri text
)
returns table (name text)
language sql
stable
security definer
set search_path to 'public', 'extensions', 'pg_temp'
as $$
  select c.name
  from public.mcp_clients c
  where c.id = p_client_id
    and p_redirect_uri = any (c.redirect_uris);
$$;

/**
 * The signed-in account approves a client: a code valid 60 s, bound to the
 * client, the redirect URI and the PKCE S256 challenge.
 */
create or replace function public.mcp_issue_code(
  p_client_id uuid,
  p_redirect_uri text,
  p_code_challenge text
)
returns text
language plpgsql
volatile
security definer
set search_path to 'public', 'extensions', 'pg_temp'
as $$
declare
  v_code text := public.mcp_new_secret('bm_code_');
begin
  if (select auth.uid()) is null
    or not public.has_permission('mcp.use')
    or not exists (select 1 from public.mcp_client(p_client_id, p_redirect_uri))
  then
    raise exception 'access_denied';
  end if;

  if p_code_challenge is null or p_code_challenge !~ '^[A-Za-z0-9_-]{43}$' then
    raise exception 'invalid_request';
  end if;

  insert into public.mcp_codes (hash, client_id, user_id, redirect_uri, code_challenge, expires_at)
  values (
    public.mcp_hash(v_code), p_client_id, (select auth.uid()), p_redirect_uri,
    p_code_challenge, now() + interval '60 seconds'
  );

  return v_code;
end;
$$;

/**
 * Trades a code for a token pair, once. The atomic update is what settles two
 * simultaneous trades: the second finds `used_at` already set. Any failure is
 * `invalid_grant`, and rolls the update back — a wrong verifier does not burn
 * the code.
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

  return query
  select * from public.mcp_new_tokens(gen_random_uuid(), v_code.client_id, v_code.user_id);
end;
$$;

/**
 * Rotates a refresh token: it is marked used, the family's access tokens are
 * revoked, and a new pair joins the family.
 *
 * A refresh token that comes back after its rotation revokes the whole family
 * and returns ZERO rows instead of raising: an exception would roll the
 * revocation back with it. Callers treat no row as `invalid_grant`.
 */
create or replace function public.mcp_refresh(
  p_refresh_token text,
  p_client_id uuid
)
returns table (access_token text, refresh_token text, expires_in int)
language plpgsql
volatile
security definer
set search_path to 'public', 'extensions', 'pg_temp'
as $$
declare
  v_hash text := public.mcp_hash(p_refresh_token);
  v_token public.mcp_tokens;
begin
  update public.mcp_tokens
  set used_at = now()
  where hash = v_hash
    and kind = 'refresh'
    and client_id = p_client_id
    and used_at is null
    and revoked_at is null
    and expires_at > now()
  returning * into v_token;

  if v_token.hash is null then
    update public.mcp_tokens t
    set revoked_at = now()
    where t.revoked_at is null
      and t.family = (
        select r.family
        from public.mcp_tokens r
        where r.hash = v_hash
          and r.kind = 'refresh'
          and r.client_id = p_client_id
          and r.used_at is not null
      );

    if found then
      return;
    end if;

    raise exception 'invalid_grant';
  end if;

  update public.mcp_tokens
  set revoked_at = now()
  where family = v_token.family
    and kind = 'access'
    and revoked_at is null;

  return query
  select * from public.mcp_new_tokens(v_token.family, v_token.client_id, v_token.user_id);
end;
$$;

/** The account behind a valid access token, or null. */
create or replace function public.mcp_resolve_token(p_access_token text)
returns uuid
language sql
stable
security definer
set search_path to 'public', 'extensions', 'pg_temp'
as $$
  select t.user_id
  from public.mcp_tokens t
  where t.hash = public.mcp_hash(p_access_token)
    and t.kind = 'access'
    and t.revoked_at is null
    and t.expires_at > now();
$$;

-- ⚠️ `from public` first: Postgres grants EXECUTE on every new function to the
-- PUBLIC pseudo-role, which `revoke … from anon` alone would leave in place.
revoke execute on function public.mcp_hash(text) from public, anon, authenticated;
revoke execute on function public.mcp_new_secret(text) from public, anon, authenticated;
revoke execute on function public.mcp_new_tokens(uuid, uuid, uuid) from public, anon, authenticated;
revoke execute on function public.mcp_register_client(text, text[]) from public;
revoke execute on function public.mcp_client(uuid, text) from public;
revoke execute on function public.mcp_issue_code(uuid, text, text) from public, anon;
revoke execute on function public.mcp_exchange_code(text, text, uuid, text) from public, authenticated;
revoke execute on function public.mcp_refresh(text, uuid) from public, authenticated;
revoke execute on function public.mcp_resolve_token(text) from public, authenticated;

grant execute on function public.mcp_register_client(text, text[]) to anon, authenticated;
grant execute on function public.mcp_client(uuid, text) to anon, authenticated;
grant execute on function public.mcp_issue_code(uuid, text, text) to authenticated;
grant execute on function public.mcp_exchange_code(text, text, uuid, text) to anon;
grant execute on function public.mcp_refresh(text, uuid) to anon;
grant execute on function public.mcp_resolve_token(text) to anon;
