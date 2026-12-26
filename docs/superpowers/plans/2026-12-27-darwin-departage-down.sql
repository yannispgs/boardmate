-- Undoes 20261227120000_darwin_departage_theories.sql: Darwin's tie-break goes
-- back to the rule 20261226120000_darwin.sql seeded, asked of the table.
-- Built with jsonb_build_*: the same value, with no multi-line literal.
begin;
update public.boardgames
set scoring = jsonb_set(
  scoring,
  '{tieBreak}',
  jsonb_build_array(
    jsonb_build_object(
      'key', 'theories',
      'label', 'Le plus de PV en Théories',
      'help', 'Points de la ligne Théories de chaque joueur à égalité. Encore à égalité : victoire partagée.',
      'source', 'ask',
      'direction', 'highest'
    )
  )
)
where name = 'Sur les traces de Darwin'
  and scoring is not null;
delete from supabase_migrations.schema_migrations where version = '20261227120000';
commit;
