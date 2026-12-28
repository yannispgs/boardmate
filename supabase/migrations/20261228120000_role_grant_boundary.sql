-- Nobody hands out a right he does not hold himself.
--
-- `roles.update` and `roles.assign` said who composes a role and who gives one,
-- never how far: an account holding either could tick any permission into a
-- role it wears, or give itself a role richer than its own, and reach the whole
-- application in one request. Now what is given is measured against what the
-- giver holds. Nothing changes for an administrator, who holds everything.
--
-- Only giving is bounded. Taking a permission off a role, or a role off an
-- account, asks for what it always did.
--
-- « Holds » is `has_permission()`, so a simulated view gives no more than the
-- roles it looks through, and the Claude connector gives nothing.
--
-- What this does not judge is a permission added later: it reaches everybody
-- already wearing the role, whoever they are. So no lock is needed between
-- giving a role and adding to it — whichever lands first, the outcome is the one
-- of the two requests made one after the other. It does mean that a role must
-- never be seen before its permissions are in it: empty, it is anybody's to
-- take, and what it receives next goes to whoever took it. Hence `create_role`
-- below.

/**
 * Whether the caller may give this role: it exists, it is not an administrator
 * one, and he holds every permission in it.
 *
 * SECURITY DEFINER for the reason `is_admin_role` is: read under the caller's
 * RLS, a role whose permissions he cannot see would look empty, and an empty
 * role is anybody's to give. An unknown role answers no.
 */
create or replace function public.can_give_role(p_role_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select exists (
    select 1
    from public.roles r
    where r.id = p_role_id
      and not r.is_admin
  ) and not exists (
    select 1
    from public.role_permissions rp
    where rp.role_id = p_role_id
      and not public.has_permission(rp.permission_key)
  );
$$;

-- `from public` first: Postgres grants EXECUTE on every new function to that
-- pseudo-role, which a revoke from `anon` leaves alone. `authenticated` keeps
-- it, because a policy runs its functions as the caller.
revoke execute on function public.can_give_role(uuid) from public, anon;
grant execute on function public.can_give_role(uuid) to authenticated;

-- Not wrapped in a `(select …)`, unlike the first condition: the key changes
-- with each row.
drop policy if exists role_permissions_insert on public.role_permissions;
create policy role_permissions_insert on public.role_permissions
  for insert to authenticated with check (
    (select public.has_permission('roles.update'))
    and public.has_permission(permission_key)
  );

drop policy if exists user_roles_insert on public.user_roles;
create policy user_roles_insert on public.user_roles
  for insert to authenticated with check (
    (select public.has_permission('roles.assign'))
    and public.can_give_role(role_id)
  );

-- The third way in: a role's own id. Permissions and assignments point at it,
-- so an account allowed to write roles could slide the administrator row under
-- the id of a role it already wears — one upsert moving three rows at once
-- satisfies every foreign key — and become an administrator without a single
-- insert the two policies above would see. The app only ever writes these two
-- columns, so they are the only ones left open.
revoke update on public.roles from anon, authenticated;
grant update (label, description) on public.roles to authenticated;

-- No policy lets anybody update these two tables, and nothing tries: a grant is
-- inserted or deleted. Said a second time in the privileges, so that a policy
-- added one day for another reason does not open a way around the two above.
revoke update on public.role_permissions, public.user_roles
  from anon, authenticated;

-- Saving a role, as in 20261227130000_set_role_permissions, but writing only
-- the permissions really missing. `on conflict do nothing` was not enough: the
-- insert policy is asked about every proposed row, the ones that turn out to be
-- there already included, so renaming a role that holds a permission the caller
-- lacks would have been refused.
--
-- Still SECURITY INVOKER, and the subquery is not blind for it: without
-- `roles.read` the lock below finds no row, and the save stops there.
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

-- Creating a role with what it holds, in one transaction: nobody can be given
-- it, nor give it to himself, between the two, and a refused permission leaves
-- no empty role behind.
--
-- SECURITY INVOKER for the same reason as above: `roles.create` for the role,
-- `roles.update` and the permission itself for each one it holds, the billable
-- guard — the policies and triggers decide, as for a direct write.
create or replace function public.create_role(
  p_key text,
  p_label text,
  p_permission_keys text[],
  p_description text default null
)
returns public.roles
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_role public.roles;
begin
  insert into public.roles (key, label, description)
  values (p_key, p_label, p_description)
  returning * into v_role;

  insert into public.role_permissions (role_id, permission_key)
  select distinct v_role.id, k.key
  from unnest(p_permission_keys) as k (key);

  return v_role;
end;
$$;

revoke execute on function public.create_role(text, text, text[], text)
  from public, anon;
grant execute on function public.create_role(text, text, text[], text)
  to authenticated;
