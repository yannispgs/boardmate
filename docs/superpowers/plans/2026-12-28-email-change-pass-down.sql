-- Undoes 20261228140000_email_change_pass.sql. Put the app that goes with the
-- earlier schema back first: the current one names the change in its deposit.
--
-- Both functions go back to what 20261213120000_login_gate_schema and
-- 20261213190000_login_gate_client_ip made them, by taking out what the
-- migration put in: a passage that is not found stops everything.
begin;

drop trigger require_email_change_pass on auth.users;
drop function public.require_email_change_pass();

-- `<change>` in a passage stands for the quoted 'email_change'.
create function pg_temp.without(p_source text, p_added text, p_before text)
returns text
language plpgsql
as $$
declare
  v_added text := replace(p_added, '<change>', quote_literal('email_change'));
begin
  if strpos(p_source, v_added) = 0 then
    raise exception 'passage not found: %', v_added;
  end if;

  return replace(p_source, v_added, p_before);
end;
$$;

do $undo$
declare
  v_pass text := pg_get_functiondef(
    'public.issue_login_pass(text, text, text, text, inet, text, text, text, text, timestamptz)'::regprocedure
  );
  v_gate text := pg_get_functiondef('public.login_gate(jsonb)'::regprocedure);
begin
  v_pass := pg_temp.without(v_pass, ', p_new_email text DEFAULT NULL::text, p_change_sent_at timestamp with time zone DEFAULT NULL::timestamp with time zone', '');
  v_pass := pg_temp.without(v_pass, $x$
  if p_via = <change>
    and (coalesce(btrim(p_new_email), '') = '' or p_change_sent_at is null)
  then
    raise exception 'an email_change pass names the new address and the send'
      using errcode = 'invalid_parameter_value';
  end if;
$x$, '');
  v_pass := pg_temp.without(v_pass, $x$
  if p_via = <change> and public.current_address_code_awaited(v_user) then
    raise exception 'the current address''s code is not retired'
      using errcode = 'object_not_in_prerequisite_state';
  end if;

  -- `clock_timestamp()`: the instant of the deposit.
$x$, E'\n');
  v_pass := pg_temp.without(v_pass, E'expires_at,\n    new_email, change_sent_at\n', E'expires_at\n');
  v_pass := pg_temp.without(v_pass, $x$clock_timestamp(), clock_timestamp() + interval '60 seconds',
    case when p_via = <change> then btrim(p_new_email) end,
    case when p_via = <change> then p_change_sent_at end
$x$, $x$now(), now() + interval '60 seconds'
$x$);

  v_gate := pg_temp.without(v_gate, $x$
  -- An address change's pass is already consumed here, by the trigger that let
  -- the address change (`require_email_change_pass`), in this very transaction:
  -- found by that instant and by the session it does not have yet.
$x$, E'\n');
  v_gate := pg_temp.without(v_gate, $x$
    and case
      when v_email_change
        then p.consumed_at = now() and p.session_id is null
      else p.consumed_at is null and p.expires_at > now()
    end
$x$, $x$
    and p.consumed_at is null
    and p.expires_at > now()
$x$);

  drop function public.issue_login_pass(text, text, text, text, inet, text, text, text, text, timestamptz);
  execute v_pass;
  execute v_gate;
end;
$undo$;

revoke execute on function public.issue_login_pass(text, text, text, text, inet, text, text, text) from public;
grant execute on function public.issue_login_pass(text, text, text, text, inet, text, text, text) to anon, authenticated;

drop function public.retire_current_address_code(text, text);
drop function public.current_address_code_awaited(uuid);

alter table public.login_passes
  drop column new_email,
  drop column change_sent_at;

delete from supabase_migrations.schema_migrations where version = '20261228140000';

notify pgrst, 'reload schema';

commit;
