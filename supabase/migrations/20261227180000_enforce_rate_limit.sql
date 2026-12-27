-- The auth rate limit, asked by Boardmate's server only.
--
-- `check_auth_rate_limit` is open to anyone holding the public key and takes
-- the key, the threshold and the durations from its caller: a stranger could
-- block any IP for a day, or restart its own count at will. This gate needs the
-- server secret, and the limits of each kind of action live here.
--
-- Expand step: the old function keeps its grants, the deployed app calls it
-- until the next deploy. A later migration revokes them.

create or replace function public.enforce_rate_limit(
  p_secret text,
  p_action text,
  p_client text
)
returns table (allowed boolean, retry_after_s int)
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_max int;
  v_window_s int;
  v_base_block_s int;
  v_max_block_s int;
begin
  if public.is_connector_call() then
    raise exception 'connector' using errcode = 'BMMCP';
  end if;

  perform public.check_server_secret(p_secret);

  case p_action
    -- Sign-in and e-mail change, one count per client: past 5 requests in a
    -- minute, blocked 5 minutes, doubled per offence up to a day.
    when 'auth' then
      v_max := 5;
      v_window_s := 60;
      v_base_block_s := 300;
      v_max_block_s := 86400;
    -- Claude registering itself. At 10 a minute one client writes 600 an hour,
    -- short of the 1 000 `mcp_register_client` keeps: alone, it cannot fill the
    -- store with registrations too young to be evicted. The block never grows:
    -- claude.ai's users may well share its servers' addresses.
    when 'mcp-register' then
      v_max := 10;
      v_window_s := 60;
      v_base_block_s := 300;
      v_max_block_s := 300;
    else
      raise exception 'unknown action' using errcode = '22023';
  end case;

  if p_client is null then
    raise exception 'missing client' using errcode = '22023';
  end if;

  -- The stored key is keyed with the secret: as long as the old function can
  -- be called with any key, nobody can name the rows counted here.
  return query
    select r.allowed, r.retry_after_s
    from public.check_auth_rate_limit(
      p_action || ':' || encode(extensions.hmac(p_client, p_secret, 'sha256'), 'hex'),
      v_max,
      v_window_s,
      v_base_block_s,
      v_max_block_s
    ) r;
end;
$$;

revoke all on function public.enforce_rate_limit(text, text, text) from public;
grant execute on function public.enforce_rate_limit(text, text, text)
  to anon, authenticated;
