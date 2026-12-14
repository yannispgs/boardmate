-- Deferred reaction to security incidents, notification, yearly purge.
--
-- The hook (`public.login_gate`) only refuses and records: it runs inside
-- GoTrue's transaction, which a refusal rolls back, and it must stay quick.
-- The reaction — ban the account, close its sessions, block the IP, notify the
-- owner — runs a little later, every minute, from pg_cron. The delay is also
-- what lets the app report its own refused sign-ins first (`app_refusals`):
-- a refusal Boardmate's server asked for is an internal fault, not an attack,
-- and must not lock a friend out nor block Vercel's IP.

-- ---------------------------------------------------------------------------
-- Closing an account's sessions
-- ---------------------------------------------------------------------------

-- Signs the account out everywhere: deleting its `auth.sessions` deletes their
-- refresh tokens too (`refresh_tokens.session_id` is `on delete cascade`), so
-- no session can be refreshed. Access tokens already issued live on until
-- they expire. Internal: the reaction below and, later, the owner's own
-- « block this account » action.
create or replace function public.close_user_sessions(p_user_id uuid)
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_count integer;
begin
  delete from auth.sessions s where s.user_id = p_user_id;
  get diagnostics v_count = row_count;

  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- Cutting an account's Claude connections off
-- ---------------------------------------------------------------------------

-- A banned account must not keep reading the app through Claude: GoTrue's ban
-- does not reach Boardmate's own OAuth store. Revokes every live token of the
-- account and journals one `mcp_revoked` per connection cut (a family), like
-- « Mon compte » does, with who did it (`by`: 'auto' or 'owner'). Expired
-- tokens are left alone: a connection already dead is not « cut off » again.
-- Internal: the reaction below and the owner's « block this account ».
create or replace function public.revoke_user_mcp_tokens(
  p_user_id uuid,
  p_by text
)
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_count integer;
begin
  with revoked as (
    update public.mcp_tokens t
    set revoked_at = now()
    where t.user_id = p_user_id
      and t.revoked_at is null
      and t.expires_at > now()
    returning t.family
  )
  insert into public.account_events (user_id, kind, detail)
  select p_user_id, 'mcp_revoked', jsonb_build_object('by', p_by)
  from (select distinct r.family from revoked r) f;
  get diagnostics v_count = row_count;

  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- The owner's addresses
-- ---------------------------------------------------------------------------

-- The addresses the owner is using right now: those of every session the
-- owner has open — the owner's own IP from the pass when there is one, else
-- Supabase's. Blocking one would shut the owner out of the app, with no screen
-- left to undo it: neither the reaction below nor the owner's own « block this
-- IP » may. Internal.
create or replace function public.owner_session_ips()
returns setof inet
language sql
stable
security definer
set search_path to ''
as $$
  select coalesce(p.ip, s.ip)
  from auth.sessions s
  join public.app_owner o on o.user_id = s.user_id
  left join public.approved_sessions a on a.session_id = s.id
  left join public.login_passes p on p.id = a.pass_id
  where coalesce(p.ip, s.ip) is not null;
$$;

-- ---------------------------------------------------------------------------
-- The reaction
-- ---------------------------------------------------------------------------

-- Handles every incident older than 45 s not processed yet; returns how many.
--
-- `out_of_app_login`: if the app reported a refusal for the same account
-- within 60 s, it was the app's own sign-in that the gate refused — an
-- internal refusal, alert only. A refresh (`auth_method = 'token_refresh'`) is
-- alert only too: an unapproved session being refreshed is one opened around
-- the gate going live, refreshed by the app's own server from Vercel's IP —
-- banning would lock a friend out and block Vercel. Otherwise someone used the
-- account outside the app: the account is banned, signed out and cut off from
-- Claude (never the owner's: the owner must keep a way in to react) and the IP
-- is blocked (never one of the app's own servers, or every friend would be
-- locked out; never one the owner is using right now).
--
-- Every incident is then notified, when the route's address and secret are in
-- Vault; without them nothing is sent, and `notified_at` stays null. Set, it
-- means « queued to pg_net », not « delivered ».
--
-- One incident at a time, each in its own subtransaction: a failing one is
-- left for the next run instead of holding the others back. `skip locked`
-- lets a manual run and the cron job overlap without doing anything twice.
create or replace function public.process_security_incidents()
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_inc public.security_incidents%rowtype;
  v_actions text[];
  v_kind text;
  v_is_owner boolean;
  v_ip_protected boolean;
  v_count integer := 0;
  v_rows integer;
  v_url text;
  v_secret text;
  v_notified timestamptz;
begin
  if public.is_connector_call() then
    raise exception 'connector' using errcode = 'BMMCP';
  end if;

  select ds.decrypted_secret into v_url
  from vault.decrypted_secrets ds
  where ds.name = 'security_notify_url';

  select ds.decrypted_secret into v_secret
  from vault.decrypted_secrets ds
  where ds.name = 'security_notify_secret';

  for v_inc in
    select *
    from public.security_incidents i
    where i.processed_at is null
      and i.occurred_at < now() - interval '45 seconds'
    order by i.id
    for update skip locked
  loop
    begin
      v_actions := '{}';
      v_kind := v_inc.kind;
      v_notified := null;

      if v_inc.kind = 'out_of_app_login'
         and v_inc.auth_method is distinct from 'token_refresh' then
        if exists (
          select 1
          from public.app_refusals r
          where r.user_id = v_inc.user_id
            and r.occurred_at between v_inc.occurred_at - interval '60 seconds'
                                  and v_inc.occurred_at + interval '60 seconds'
        ) then
          v_kind := 'internal_refusal';
        else
          v_is_owner := exists (
            select 1 from public.app_owner o where o.user_id = v_inc.user_id
          );
          -- Never blocked: a server's IP, or one the owner is using. Read
          -- before the sessions are closed: one of them may be the very
          -- session that makes this IP a server's.
          v_ip_protected := exists (
            select 1 from public.server_ips() s where s = v_inc.ip
          ) or exists (
            select 1 from public.owner_session_ips() o where o = v_inc.ip
          );

          if v_inc.user_id is not null and not v_is_owner then
            -- Not `'infinity'`: GoTrue cannot read it back, and every request
            -- touching the account (even the admin's unban) then fails with a
            -- 500. A hundred years is GoTrue's own idea of « for good »
            -- (`ban_duration: 876000h`).
            --
            -- An account already banned for good is left as it is: no second
            -- `account_blocked` event for the same state. A shorter ban (the
            -- owner's, by hand) is extended: this is a new intrusion. « For
            -- good » is read as « more than 50 years left », half the span set
            -- here, so a ban set by an earlier run always counts.
            update auth.users
            set banned_until = now() + interval '100 years'
            where id = v_inc.user_id
              and (banned_until is null
                   or banned_until < now() + interval '50 years');
            get diagnostics v_rows = row_count;

            if v_rows > 0 then
              v_actions := array_append(v_actions, 'account_blocked');
              insert into public.account_events (user_id, kind, detail)
              values (
                v_inc.user_id,
                'account_blocked',
                jsonb_build_object('by', 'auto', 'incident_id', v_inc.id)
              );
            end if;

            if public.close_user_sessions(v_inc.user_id) > 0 then
              v_actions := array_append(v_actions, 'sessions_closed');
            end if;

            if public.revoke_user_mcp_tokens(v_inc.user_id, 'auto') > 0 then
              v_actions := array_append(v_actions, 'mcp_revoked');
            end if;
          end if;

          if v_inc.ip is not null and not v_ip_protected then
            -- An expired block is renewed; a live one is left as it is (a
            -- live block never lets the sign-in reach this point anyway).
            insert into public.blocked_ips (ip, reason, incident_id)
            values (v_inc.ip, 'auto', v_inc.id)
            on conflict (ip) do update
              set blocked_at = now(),
                  until = null,
                  reason = 'auto',
                  incident_id = excluded.incident_id,
                  blocked_by = null
              where public.blocked_ips.until is not null
                and public.blocked_ips.until <= now();
            get diagnostics v_rows = row_count;

            if v_rows > 0 then
              v_actions := array_append(v_actions, 'ip_blocked');
            end if;
          end if;
        end if;
      end if;

      if v_url is not null and v_secret is not null then
        perform net.http_post(
          url := v_url,
          body := jsonb_build_object('incident_id', v_inc.id),
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'Authorization', 'Bearer ' || v_secret
          )
        );
        -- Queued, not delivered: pg_net sends it after this transaction
        -- commits, and a failure only shows in `net._http_response`.
        v_notified := now();
      end if;

      update public.security_incidents
      set kind = v_kind,
          actions_taken = v_actions,
          notified_at = v_notified,
          processed_at = now()
      where id = v_inc.id;

      v_count := v_count + 1;
    exception when others then
      raise warning 'process_security_incidents: incident % left for later: %',
        v_inc.id, sqlerrm;
    end;
  end loop;

  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- Purge
-- ---------------------------------------------------------------------------

-- History is kept one year. Blocked IPs stay until someone unblocks them (an
-- incident they point to may go: `incident_id` is `on delete set null`, like
-- `approved_sessions.pass_id`). Approved sessions go with their session: once
-- signed out, the row only says « this id was approved », of no further use.
create or replace function public.purge_security_history()
returns void
language plpgsql
security definer
set search_path to ''
as $$
begin
  if public.is_connector_call() then
    raise exception 'connector' using errcode = 'BMMCP';
  end if;

  delete from public.account_events
  where occurred_at < now() - interval '1 year';

  delete from public.security_incidents
  where occurred_at < now() - interval '1 year';

  delete from public.login_passes
  where created_at < now() - interval '1 year';

  delete from public.app_refusals
  where occurred_at < now() - interval '1 year';

  delete from public.approved_sessions a
  where not exists (select 1 from auth.sessions s where s.id = a.session_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke execute on function public.close_user_sessions(uuid)
  from public, anon, authenticated, service_role;
revoke execute on function public.revoke_user_mcp_tokens(uuid, text)
  from public, anon, authenticated, service_role;
revoke execute on function public.owner_session_ips()
  from public, anon, authenticated, service_role;

-- `service_role` keeps these two: the tests run them on demand.
revoke execute on function public.process_security_incidents()
  from public, anon, authenticated;
revoke execute on function public.purge_security_history()
  from public, anon, authenticated;
grant execute on function public.process_security_incidents() to service_role;
grant execute on function public.purge_security_history() to service_role;

-- ---------------------------------------------------------------------------
-- Schedule
-- ---------------------------------------------------------------------------

-- Unscheduled first, so a replay leaves exactly one job of each.
do $$
begin
  if exists (select 1 from cron.job where jobname = 'security-incidents') then
    perform cron.unschedule('security-incidents');
  end if;
  if exists (select 1 from cron.job where jobname = 'security-purge') then
    perform cron.unschedule('security-purge');
  end if;
end;
$$;

select cron.schedule(
  'security-incidents',
  '* * * * *',
  'select public.process_security_incidents()'
);

-- 03:17 UTC, off the hour when scheduled jobs pile up.
select cron.schedule(
  'security-purge',
  '17 3 * * *',
  'select public.purge_security_history()'
);
