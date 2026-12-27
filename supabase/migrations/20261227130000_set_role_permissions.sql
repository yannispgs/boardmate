-- Saving a role's grants, in one piece.
--
-- The app used to take grants away, then add the new ones, in two requests:
-- two saves of the same role at the same moment could each remove, then each
-- add, and leave the role holding the union of both — more than either
-- account had confirmed. Here the whole replacement holds the role's row, so
-- a second save waits for the first, then replaces it.
--
-- SECURITY INVOKER on purpose: the policies on `roles` and `role_permissions`
-- (`roles.update`) and the billable guard still decide, as for a direct write.
-- Only the difference is written, so the history records what really changed.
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

revoke execute on function public.set_role_permissions(uuid, text[])
  from public, anon;
grant execute on function public.set_role_permissions(uuid, text[])
  to authenticated;
