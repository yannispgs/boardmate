-- Way back from supabase/migrations/20261223120000_team_mode.sql — not a
-- migration, run by hand only if the team mode has to come out.
--
-- ⚠️ READ FIRST — it rewrites history. Every party played in teams becomes a
-- classic party with several winners (the whole winning team, flagged
-- is_winner), and so COUNTS AGAIN in the individual stats: win rates,
-- rankings, records, the home page — exactly what the team mode keeps them
-- out of. Before running it, export the `mode = 'teams'` games (and their
-- game_players rows) or delete them, or knowingly accept that consequence.
--
-- Puts the base back exactly as it stood: the three guards gone, the three
-- columns dropped (teams parties then read as classic ones, their seats on no
-- team), and the « En équipe » reminder taken off Symbiose's sheet, every
-- other line untouched. Delete the migration's row from
-- supabase_migrations.schema_migrations afterwards so it can run again.

begin;

drop trigger if exists freeze_game_mode on public.games;
drop function if exists public.freeze_game_mode();

drop trigger if exists guard_team_mode on public.games;
drop function if exists public.guard_team_mode();

drop trigger if exists guard_seat_team on public.game_players;
drop function if exists public.guard_seat_team();

update public.boardgames b
set scoring = jsonb_set(
  b.scoring,
  '{sheet}',
  (
    select jsonb_agg(
      case
        when item ->> 'key' in ('6a718a04', '1d5563a6') then item - 'teamNote'
        else item
      end
      order by ord
    )
    from jsonb_array_elements(b.scoring -> 'sheet') with ordinality as s(item, ord)
  )
)
where b.name = 'Symbiose'
  and jsonb_typeof(b.scoring -> 'sheet') = 'array'
  and jsonb_array_length(b.scoring -> 'sheet') > 0;

alter table public.boardgames drop column if exists team_formats;
alter table public.game_players drop column if exists team;
alter table public.games drop column if exists mode;

commit;
