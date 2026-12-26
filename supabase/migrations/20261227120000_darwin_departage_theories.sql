-- Sur les traces de Darwin: its tie-break now reads the Théories line straight
-- off the score sheet the table has just filled in, instead of asking the table
-- for those same points again (new tie-break source `category`).
--
-- The rulebook's rule is unchanged — the most points in Théories, then a shared
-- victory — so the rule keeps its key `theories`; its hint goes, as there is
-- nothing left to enter.
--
-- Data only, keyed on the NAME like the game's own migration, and replayable:
-- it sets the same value every time. Down:
--   docs/superpowers/plans/2026-12-27-darwin-departage-down.sql
update public.boardgames
set scoring = jsonb_set(
  scoring,
  '{tieBreak}',
  '[
    {
      "key": "theories",
      "label": "Le plus de PV en Théories",
      "source": "category",
      "category": "theories",
      "direction": "highest"
    }
  ]'::jsonb
)
where name = 'Sur les traces de Darwin'
  and scoring is not null;
