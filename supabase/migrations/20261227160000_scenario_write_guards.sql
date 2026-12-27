-- Two rules on scenarios that only the screens were keeping.
--
-- An official scenario cannot be created nor deleted from the app, whoever
-- asks. But the update policy let `is_official` itself be changed: turn it off,
-- and the delete went through; turn it on, and a home-made scenario became
-- official. The app only ever updates these four columns, so they are the only
-- ones left open — an official scenario's typo can still be fixed.
revoke update on public.extension_scenarios from anon, authenticated;
grant update (name, target_score, board_spec, sort_order)
  on public.extension_scenarios to authenticated;

-- The bounds the editor announces. A target of 0 — the field left empty — made
-- a party won before its first turn. `not valid`: a row already out of bounds
-- does not stop the migration, it is only asked to comply at its next save.
alter table public.extension_scenarios
  drop constraint if exists extension_scenarios_target_score_check;
alter table public.extension_scenarios
  add constraint extension_scenarios_target_score_check
  check (target_score between 1 and 30) not valid;
