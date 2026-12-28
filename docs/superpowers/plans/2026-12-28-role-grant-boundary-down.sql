-- Undoes 20261228120000_role_grant_boundary.sql: `roles.update` and
-- `roles.assign` go back to giving any permission and any role that is not an
-- administrator one. Reopens the ways to a right one does not hold. Not while an
-- app calling `create_role` is deployed: put the previous app back first.
-- Run 2026-12-28-role-edit-conflict-down.sql before this one.
--
-- `set_role_permissions(uuid, text[])` stays as this migration left it: leaving
-- the keys already there alone changes nothing under the policies put back here.
begin;

do $$
begin
  if exists (
    select 1 from supabase_migrations.schema_migrations
    where version = '20261228130000'
  ) then
    raise exception 'run 2026-12-28-role-edit-conflict-down.sql first';
  end if;
end;
$$;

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

delete from supabase_migrations.schema_migrations where version = '20261228120000';
commit;
