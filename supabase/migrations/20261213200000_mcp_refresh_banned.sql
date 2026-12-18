-- A banned account cannot refresh its Claude connection.
--
-- Banning an account (the incident reaction, the owner's « block this
-- account ») revokes its Claude tokens (`revoke_user_mcp_tokens`). The refresh
-- also checks the ban itself, so that a ban set any other way — or a token
-- minted in the seconds around it — cannot outlive it: a refresh token of a
-- banned account is refused like an unknown one (`invalid_grant`), and left
-- as it was — usable again once the account is unblocked, unless revoked.
--
-- As before otherwise (20261207130000_mcp_oauth_store): the rotation, and the
-- whole family revoked when a spent refresh token comes back. Grants are kept
-- by `create or replace`.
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
    and not exists (
      select 1
      from auth.users u
      where u.id = mcp_tokens.user_id
        and u.banned_until > now()
    )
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
