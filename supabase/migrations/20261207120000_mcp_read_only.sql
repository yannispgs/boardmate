-- The Claude connector reads, and only reads — whatever the account behind it
-- may do in the app.
--
-- A connector token is a full `authenticated` Supabase JWT: anyone can register
-- an OAuth client, and an account that approves the wrong one hands it a token
-- PostgREST would let write. What tells it apart is the `client_id` claim the
-- OAuth server adds; the app's own sessions never carry one.
--
-- Every write policy goes through `has_permission`, which goes through
-- `has_real_permission`: narrowing the latter to read permissions shuts them
-- all at once. The two writes that ask for no permission (logos, a role
-- simulation) are shut one by one below.

/** Whether the request comes through an OAuth client — the Claude connector. */
create or replace function public.is_connector_call()
returns boolean
language sql
stable
set search_path to 'public', 'pg_temp'
as $$
  select (select auth.jwt()) ->> 'client_id' is not null;
$$;

create or replace function public.has_real_permission(p_key text)
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select (
    not public.is_connector_call()
    or exists (
      select 1 from public.permissions p
      where p.key = p_key and p.action = 'read'
    )
  ) and (
    exists (
      select 1
      from public.user_roles ur
      join public.roles r on r.id = ur.role_id
      where ur.user_id = (select auth.uid())
        and r.is_admin
    ) or exists (
      select 1
      from public.user_roles ur
      join public.role_permissions rp on rp.role_id = ur.role_id
      where ur.user_id = (select auth.uid())
        and rp.permission_key = p_key
    )
  );
$$;

-- Logos are open to every signed-in account, with no permission to narrow.
create policy "storage_no_connector_insert"
  on storage.objects as restrictive for insert to authenticated
  with check (not public.is_connector_call());

create policy "storage_no_connector_update"
  on storage.objects as restrictive for update to authenticated
  using (not public.is_connector_call());

create policy "storage_no_connector_delete"
  on storage.objects as restrictive for delete to authenticated
  using (not public.is_connector_call());

-- Starting a simulation asks only for `roles.read`; a connector holding it
-- could still narrow the account's own app for a quarter of an hour.
create or replace function public.refuse_connector_simulation()
returns trigger
language plpgsql
set search_path to 'public', 'pg_temp'
as $$
begin
  if public.is_connector_call() then
    raise exception 'Le connecteur Claude ne fait que lire';
  end if;

  return new;
end;
$$;

create trigger permission_simulations_no_connector
  before insert or update on public.permission_simulations
  for each row execute function public.refuse_connector_simulation();
