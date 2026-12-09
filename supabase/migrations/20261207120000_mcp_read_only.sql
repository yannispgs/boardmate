-- The Claude connector reads, and only reads — whatever the account behind it
-- may do in the app.
--
-- `/api/mcp` reads as the account through a 5-minute internal token: a full
-- `authenticated` JWT Boardmate signs with the key Supabase Auth trusts, which
-- PostgREST would let write. What tells it apart is its `mcp` claim; the app's
-- own sessions never carry one, and the Boardmate token Claude holds
-- (`bm_at_…`) opens neither the database nor the Auth API.
--
-- Every write policy goes through `has_permission`, which goes through
-- `has_real_permission`: narrowing the latter to read permissions shuts them
-- all at once. It also asks for `mcp.use` itself, so taking the right away
-- stops a connector at the database too, not only at `/api/mcp`. The two
-- writes that ask for no permission (logos, a role simulation) are shut one by
-- one below.

/** Whether the request comes through the Claude connector's internal token. */
create or replace function public.is_connector_call()
returns boolean
language sql
stable
set search_path to 'public', 'pg_temp'
as $$
  select coalesce(((select auth.jwt()) ->> 'mcp')::boolean, false);
$$;

create or replace function public.has_real_permission(p_key text)
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  with mine as (
    select r.id, r.is_admin
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    where ur.user_id = (select auth.uid())
  ),
  -- Of the asked key and the connector's own, the ones the caller holds — as
  -- before this migration: an administrator role holds every key.
  held (key) as (
    select k.key
    from (values (p_key), ('mcp.use')) as k (key)
    where exists (select 1 from mine where mine.is_admin)
      or exists (
        select 1
        from mine
        join public.role_permissions rp on rp.role_id = mine.id
        where rp.permission_key = k.key
      )
  )
  select exists (select 1 from held where held.key = p_key)
    and (
      not public.is_connector_call()
      or (
        exists (select 1 from held where held.key = 'mcp.use')
        and exists (
          select 1 from public.permissions p
          where p.key = p_key and p.action = 'read'
        )
      )
    );
$$;

-- Logos are open to every signed-in account, with no permission to narrow.
drop policy if exists "storage_no_connector_insert" on storage.objects;
create policy "storage_no_connector_insert"
  on storage.objects as restrictive for insert to authenticated
  with check (not public.is_connector_call());

drop policy if exists "storage_no_connector_update" on storage.objects;
create policy "storage_no_connector_update"
  on storage.objects as restrictive for update to authenticated
  using (not public.is_connector_call());

drop policy if exists "storage_no_connector_delete" on storage.objects;
create policy "storage_no_connector_delete"
  on storage.objects as restrictive for delete to authenticated
  using (not public.is_connector_call());

-- Starting a simulation asks only for `roles.read`, and stopping one for
-- nothing: a connector could still narrow the account's own app for a quarter
-- of an hour, or cut short the preview an administrator is running.
create or replace function public.refuse_connector_simulation()
returns trigger
language plpgsql
set search_path to 'public', 'pg_temp'
as $$
begin
  if public.is_connector_call() then
    raise exception 'Le connecteur Claude ne fait que lire';
  end if;

  return coalesce(new, old);
end;
$$;

drop trigger if exists permission_simulations_no_connector
  on public.permission_simulations;
create trigger permission_simulations_no_connector
  before insert or update or delete on public.permission_simulations
  for each row execute function public.refuse_connector_simulation();

revoke execute on function public.is_connector_call() from public;
revoke execute on function public.refuse_connector_simulation() from public;
revoke execute on function public.is_connector_call() from anon;
grant execute on function public.is_connector_call() to authenticated;
