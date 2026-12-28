-- Saving a role refuses to work from an outdated reading, and lets an account
-- give up its own right to edit roles.
--
-- 1. The editor sends every box, ticked or not. A permission taken off the role
--    while it was open came back with the save, and nobody was told: the recap
--    compares the boxes with the role as it was read. The save now carries that
--    reading, and stops when the role holds something else.
-- 2. The rows already there were looked for after the delete. Whoever had just
--    unticked the `roles.read` they held through this role no longer saw
--    them, tried to insert them again, and was refused.
--
-- The policies of 20261228120000_role_grant_boundary still judge every
-- permission added.

-- Dropped first: a second signature would make every call ambiguous. The app
-- before this one names two arguments, and falls on this function all the same.
drop function if exists public.set_role_permissions(uuid, text[]);

/**
 * Brings a role to exactly `p_permission_keys`, all or nothing.
 *
 * `p_expected_keys` is what the role held when it was read, in any order: BMROL
 * when it holds something else by now. Left out by the previous app, which is
 * then not checked.
 *
 * `p_label`, when given, renames the role in the same transaction, and
 * `p_description` goes with it (null clears it). Left out, neither is touched.
 */
create or replace function public.set_role_permissions(
  p_role_id uuid,
  p_permission_keys text[],
  p_expected_keys text[] default null,
  p_label text default null,
  p_description text default null
)
returns void
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_held text[];
begin
  -- A null compares with nothing: what was meant to be taken off would stay,
  -- and the call would still answer that all went well.
  if p_permission_keys is null
    or array_position(p_permission_keys, null) is not null
  then
    raise exception 'null permission key'
      using errcode = 'null_value_not_allowed';
  end if;

  -- Under RLS this lock asks for the right to read and update the role: no row
  -- means the role is gone or the caller may not touch it.
  perform 1 from public.roles where id = p_role_id for update;

  if not found then
    raise exception 'refusée' using errcode = 'insufficient_privilege';
  end if;

  -- Read once, for the comparison and for what is missing below: a permission
  -- taken off by a direct delete, which this lock does not hold back, is then
  -- not taken for one to add.
  select coalesce(array_agg(rp.permission_key), '{}')
    into v_held
    from public.role_permissions rp
   where rp.role_id = p_role_id;

  if p_expected_keys is not null
    and not (v_held @> p_expected_keys and v_held <@ p_expected_keys)
  then
    raise exception 'role changed since it was read' using errcode = 'BMROL';
  end if;

  if p_label is not null then
    update public.roles
       set label = p_label,
           description = p_description
     where id = p_role_id;
  end if;

  -- Only what is missing: the insert policy is asked about every proposed row,
  -- and one already there may be a permission the caller lacks. Before the
  -- delete, which may take off the caller's own right to edit roles.
  -- `on conflict` still covers a key listed twice.
  insert into public.role_permissions (role_id, permission_key)
  select p_role_id, k.key
    from unnest(p_permission_keys) as k (key)
   where k.key <> all (v_held)
  on conflict do nothing;

  delete from public.role_permissions
   where role_id = p_role_id
     and permission_key <> all (p_permission_keys);
end;
$$;

-- The drop took the privileges with it.
revoke execute on function
  public.set_role_permissions(uuid, text[], text[], text, text)
  from public, anon;
grant execute on function
  public.set_role_permissions(uuid, text[], text[], text, text)
  to authenticated;

notify pgrst, 'reload schema';
