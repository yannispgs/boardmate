-- Undoes 20261228130000_role_edit_conflict.sql: a save made from an outdated
-- reading puts back what was taken off since, and an account can no longer
-- untick its own right to read and edit roles. Not while an app sending
-- `p_expected_keys` is deployed: put the previous app back first. To go further
-- back, run this one before 2026-12-28-role-grant-boundary-down.sql.
begin;

drop function if exists
  public.set_role_permissions(uuid, text[], text[], text, text);

-- Back to 20261228120000_role_grant_boundary.
create or replace function public.set_role_permissions(
  p_role_id uuid,
  p_permission_keys text[]
)
returns void
language plpgsql
security invoker
set search_path to ''
as $$
begin
  -- Under RLS this lock asks for the right to update the role: no row means
  -- the role is gone or the caller may not touch it.
  perform 1 from public.roles where id = p_role_id for update;

  if not found then
    raise exception 'refusée' using errcode = 'insufficient_privilege';
  end if;

  delete from public.role_permissions
  where role_id = p_role_id
    and permission_key <> all (p_permission_keys);

  -- `on conflict` still covers a key listed twice.
  insert into public.role_permissions (role_id, permission_key)
  select p_role_id, k.key
  from unnest(p_permission_keys) as k (key)
  where not exists (
    select 1
    from public.role_permissions rp
    where rp.role_id = p_role_id
      and rp.permission_key = k.key
  )
  on conflict do nothing;
end;
$$;

revoke execute on function public.set_role_permissions(uuid, text[])
  from public, anon;
grant execute on function public.set_role_permissions(uuid, text[])
  to authenticated;

notify pgrst, 'reload schema';

delete from supabase_migrations.schema_migrations where version = '20261228130000';
commit;
