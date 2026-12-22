-- What the alert e-mail says of an incident, for Boardmate's server.
--
-- pg_net only hands the route an incident id (`process_security_incidents`);
-- the route reads the rest here. The server has no `service_role` key (the
-- owner's decision), so this is an RPC open to `anon` and locked by the
-- server's secret, like `issue_login_pass`.

-- The incident and the owner's address, or null when no incident has this id.
-- `account_email`: the address the incident names, else its account's own
-- (an incident may carry an account and no address). `ip_verified`: the IP is
-- a pass's, not only the one the caller declared. `owner_email` is null
-- when no owner is set: the caller has nowhere to send the alert then.
create or replace function public.incident_for_notification(
  p_secret text,
  p_incident_id bigint
)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_result jsonb;
begin
  if public.is_connector_call() then
    raise exception 'connector' using errcode = 'BMMCP';
  end if;

  perform public.check_server_secret(p_secret);

  select jsonb_build_object(
    'id', i.id,
    'kind', i.kind,
    'occurred_at', i.occurred_at,
    'account_email', coalesce(i.email, u.email),
    'ip', host(i.ip),
    'ip_verified', i.ip_verified,
    'country', i.country,
    'city', i.city,
    'user_agent', i.user_agent,
    'actions_taken', to_jsonb(i.actions_taken),
    'owner_email', (
      select ou.email
      from public.app_owner o
      join auth.users ou on ou.id = o.user_id
    )
  )
  into v_result
  from public.security_incidents i
  left join auth.users u on u.id = i.user_id
  where i.id = p_incident_id;

  return v_result;
end;
$$;

-- The server calls it without a signed-in user; the secret is the lock.
-- `authenticated` too, like the other secret-locked RPCs: a signed-in
-- visitor's client is no more trusted than an anonymous one, and the
-- connector's refusal above can only be reached with a grant.
revoke execute on function public.incident_for_notification(text, bigint)
  from public;
grant execute on function public.incident_for_notification(text, bigint)
  to anon, authenticated;
