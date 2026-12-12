-- « Mon compte »: the signed-in account lists the Claude connections it has
-- approved, and cuts one off.
--
-- A connection is a consent: one token family. `public.mcp_tokens` is closed to
-- clients, so reads and revocations go through SECURITY DEFINER functions
-- pinned to `auth.uid()`. Each refuses the connector's internal token first —
-- Claude must not read, nor cut, its own access.

-- When each token was minted, to say when a consent was granted and last used
-- (a refresh mints a new pair). Rows minted before this column existed get
-- their real mint time back: `mcp_new_tokens` has always set `expires_at` to
-- the mint time plus a fixed lifetime (3600 seconds for an access token, 30
-- days for a refresh token, see 20261207130000_mcp_oauth_store).
alter table public.mcp_tokens
  add column if not exists created_at timestamptz;

update public.mcp_tokens
set created_at = expires_at - case kind
  when 'access' then interval '3600 seconds'
  else interval '30 days'
end
where created_at is null;

alter table public.mcp_tokens
  alter column created_at set default now(),
  alter column created_at set not null;

-- One row per live consent: its family still holds a refresh token that is
-- neither revoked, spent nor expired. A rotated family keeps one (the new one).
create or replace function public.my_mcp_connections()
returns table (
  family uuid,
  client_name text,
  granted_at timestamptz,
  last_used_at timestamptz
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
    select t.family,
           c.name,
           min(t.created_at),
           max(t.created_at)
    from public.mcp_tokens t
    join public.mcp_clients c on c.id = t.client_id
    where t.user_id = (select auth.uid())
    group by t.family, c.name
    having bool_or(
      t.kind = 'refresh'
      and t.revoked_at is null
      and t.used_at is null
      and t.expires_at > now()
    )
    order by max(t.created_at) desc;
end;
$$;

-- Cuts one consent off: every token of the family stops resolving. Another
-- account's family and an unknown one answer the same way (BMNOF), so ids
-- cannot be probed.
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
end;
$$;

revoke all on function public.my_mcp_connections() from public, anon;
revoke all on function public.revoke_my_mcp_connection(uuid) from public, anon;
grant execute on function public.my_mcp_connections() to authenticated;
grant execute on function public.revoke_my_mcp_connection(uuid) to authenticated;
