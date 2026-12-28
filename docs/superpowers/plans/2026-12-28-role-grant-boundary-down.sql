-- Undoes 20261228120000_role_grant_boundary.sql: `roles.update` and
-- `roles.assign` go back to giving any permission and any role that is not an
-- administrator one. Reopens the ways to a right one does not hold. Not while an
-- app calling `create_role` is deployed: put the previous app back first.
-- Run 2026-12-28-role-edit-conflict-down.sql before this one.
begin;

drop policy if exists user_roles_insert on public.user_roles;
create policy user_roles_insert on public.user_roles
  for insert to authenticated with check (
    (select public.has_permission('roles.assign'))
    and not public.is_admin_role(role_id)
  );

drop policy if exists role_permissions_insert on public.role_permissions;
create policy role_permissions_insert on public.role_permissions
  for insert to authenticated with check (
    (select public.has_permission('roles.update'))
  );

drop function if exists public.can_give_role(uuid);
drop function if exists public.create_role(text, text, text[], text);

grant update on public.role_permissions, public.user_roles
  to anon, authenticated;

revoke update (label, description) on public.roles from authenticated;
grant update on public.roles to anon, authenticated;

-- The version of 20261228130000_role_edit_conflict, should it still be there:
-- next to the one below, it would make every call ambiguous.
drop function if exists
  public.set_role_permissions(uuid, text[], text[], text, text);

-- Back to 20261227130000_set_role_permissions (grants kept by `create or
-- replace`).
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

  insert into public.role_permissions (role_id, permission_key)
  select p_role_id, k.key
  from unnest(p_permission_keys) as k (key)
  on conflict do nothing;
end;
$$;

delete from supabase_migrations.schema_migrations where version = '20261228120000';
commit;
