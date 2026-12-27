-- Client registration, asked by Boardmate's server only.
--
-- `mcp_register_client` is open to anyone holding the public key, so a limit
-- kept by the server's own route would be walked around by calling it. This
-- gate needs the server secret; the route counts the caller first, through
-- `enforce_rate_limit`.
--
-- Expand step: the open function keeps its grants, the deployed app calls it
-- until the next deploy. A later migration revokes them.
create or replace function public.mcp_register_client_gated(
  p_secret text,
  p_name text,
  p_redirect_uris text[]
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $$
begin
  perform public.check_server_secret(p_secret);

  return public.mcp_register_client(p_name, p_redirect_uris);
end;
$$;

revoke all on function public.mcp_register_client_gated(text, text, text[])
  from public;
grant execute on function public.mcp_register_client_gated(text, text, text[])
  to anon, authenticated;
