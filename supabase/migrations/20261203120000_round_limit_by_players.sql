-- How many tours a fixed-length game lasts can depend on how many sit at the
-- table: a count per number of players, keyed by that number (« 2 » → 10,
-- « 3 » → 9…). A count absent from it falls back on `round_limit`, as before;
-- an empty object — every game today — changes nothing.
alter table public.boardgames
  add column if not exists round_limit_by_players jsonb not null default '{}'::jsonb;

alter table public.boardgames
  drop constraint if exists boardgames_round_limit_by_players_object;
alter table public.boardgames
  add constraint boardgames_round_limit_by_players_object
  check (jsonb_typeof(round_limit_by_players) = 'object');

comment on column public.boardgames.round_limit_by_players is
  'Tours per number of players ({"2": 10, "3": 9}); a count absent falls back on round_limit.';

-- Down:
--   alter table public.boardgames drop column round_limit_by_players;
