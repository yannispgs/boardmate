-- A full client store no longer shuts the Claude connector's door.
--
-- Registration is open to anyone (RFC 7591) and capped at 1 000 clients, never
-- purged: a thousand anonymous requests were enough to refuse every new
-- connection for good. At the cap, the oldest client no account ever approved
-- (no code, no token) now makes room for the new one. An approved client is
-- never removed, and the cap still bounds the table.
--
-- Same signature, same answers: only the refusal at the cap changes. The rest
-- of the body is that of `20261207130000_mcp_oauth_store.sql`.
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
    delete from public.mcp_clients
    where id = (
      select c.id
      from public.mcp_clients c
      where not exists (select 1 from public.mcp_codes k where k.client_id = c.id)
        and not exists (select 1 from public.mcp_tokens t where t.client_id = c.id)
      order by c.created_at, c.id
      limit 1
    );

    if not found then
      raise exception 'too_many_clients';
    end if;
  end if;

  insert into public.mcp_clients (name, redirect_uris)
  values (p_name, p_redirect_uris)
  returning id into v_id;

  return v_id;
end;
$$;
