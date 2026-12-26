-- Undoes 20261226120000_darwin.sql — only while no party of the game exists
-- (games reference the boardgame; the delete then fails, which is the guard).
begin;
delete from public.extensions where name = 'Sur les traces de Darwin - Correspondances';
delete from public.config_templates
  where boardgame_id = (select id from public.boardgames where name = 'Sur les traces de Darwin');
delete from public.boardgames where name = 'Sur les traces de Darwin';
delete from supabase_migrations.schema_migrations where version = '20261226120000';
commit;
