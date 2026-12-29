-- Undoes 20261228150000_csp_alerts.sql. Put the app that goes with the earlier
-- schema back first: the current one would only log that its alerts fail.
-- Loses the memory of the alerts already sent, nothing else.
begin;

drop function public.confirm_csp_alert(text, bigint);
drop function public.reserve_csp_alert(text, text, text);
drop table public.csp_alerts;

delete from supabase_migrations.schema_migrations where version = '20261228150000';

notify pgrst, 'reload schema';

commit;
