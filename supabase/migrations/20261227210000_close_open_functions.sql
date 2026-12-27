-- Closes the two functions the app no longer calls. Each let anyone holding the
-- public key do the server's job: `check_auth_rate_limit` takes the key and the
-- durations from its caller, so a stranger could block any address for a day;
-- `mcp_register_client` registers an application without going through the limit.
--
-- Contract step of 20261227180000_enforce_rate_limit.sql and
-- 20261227190000_mcp_register_gate.sql. Revoked, not dropped: the gates those
-- added, `enforce_rate_limit` and `mcp_register_client_gated`, are `security
-- definer` and still call them as their owner.

revoke all on function public.check_auth_rate_limit(text, int, int, int, int)
  from public, anon, authenticated;
revoke all on function public.mcp_register_client(text, text[])
  from public, anon, authenticated;

-- Down:
--   grant execute on function
--     public.check_auth_rate_limit(text, int, int, int, int),
--     public.mcp_register_client(text, text[])
--     to anon, authenticated;
