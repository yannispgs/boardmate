-- Every game opens on a preparation phase: the table sets the box up, the
-- clock does not run, and « Lancer la partie » (or a tap on the clock) starts
-- the first turn. `play_started_at` is when that happened; null while the
-- table is still setting up.
--
-- Only the app's own creation writes the null. Anything else that inserts a
-- game — a phone still on the previous version during a deploy, a seeded
-- fixture — gets a game already launched, which is what it expects. Games
-- created before the phase existed were launched on creation, so they are
-- filled in with their creation date and none of them goes back to preparing.
-- Only the ongoing ones: an ended game is never preparing, and every row this
-- touches is written to the audit log for good.
alter table public.games
  add column if not exists play_started_at timestamptz;

update public.games
  set play_started_at = started_at
  where play_started_at is null
    and status = 'ongoing';

alter table public.games
  alter column play_started_at set default now();

comment on column public.games.play_started_at is
  'When the first turn started; null while the table is still setting up.';

-- Down:
--   alter table public.games drop column play_started_at;
