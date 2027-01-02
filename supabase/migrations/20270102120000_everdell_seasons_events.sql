-- Everdell's seasons and events, as data any game may carry.
--
-- Seasons: every player goes through them at their own pace, so the season is
-- a column of the seat, not of the game. Opening one is done with a turn
-- (« Saison suivante » ends it), and « Tour précédent » has to take both back:
-- the turn's row remembers the season it opened.
--
-- Events: they are milestones (one holder each, a line of the sheet they fill
-- in), with two things Terraforming Mars had no use for — points that differ
-- from one to the next, or are only known once it is taken, and special ones
-- of which each party draws four.
--
-- Additive: an app from before this migration keeps playing, and never names
-- a season or a draw. No policy, role or table is created or changed.

alter table public.game_players
  add column if not exists season smallint not null default 1;

alter table public.game_turns
  add column if not exists opened_season smallint;

alter table public.game_milestones
  add column if not exists points integer;

alter table public.games
  add column if not exists milestone_draw jsonb;

alter table public.game_players
  drop constraint if exists game_players_season_check;
alter table public.game_players
  add constraint game_players_season_check check (season >= 1);

alter table public.game_milestones
  drop constraint if exists game_milestones_points_check;
alter table public.game_milestones
  add constraint game_milestones_points_check check (points >= 0);

alter table public.games
  drop constraint if exists games_milestone_draw_check;
alter table public.games
  add constraint games_milestone_draw_check
  check (jsonb_typeof(milestone_draw) = 'array');

comment on column public.game_players.season is
  'The season this player is in, 1-based, for a game whose stages name some. '
  'Inert otherwise.';
comment on column public.game_turns.opened_season is
  'The season this turn moved its player into, 1-based; null for a plain turn.';
comment on column public.game_milestones.points is
  'What this claim is worth, when it differs from the catalogue; null follows '
  'the catalogue.';
comment on column public.games.milestone_draw is
  'Keys of the drawn milestones on the table this party. Null or empty until '
  'somebody picks them.';
comment on column public.boardgames.milestones is
  'Claimable milestones, as { "label", "points", "max", "scoreKey", "draw", '
  '"catalogue": [{ "key", "label", "hint", "icon", "color", "points", '
  '"drawn" }] }. "draw" is how many of the entries marked "drawn" a party '
  'plays with. Null when the game has none.';

-- The signature grows by one defaulted argument. The old one has to go first:
-- PostgREST cannot choose between two that both answer the same call. The app
-- already deployed omits the new argument and finds this function.
drop function if exists
  public.advance_turn(uuid, jsonb, jsonb, jsonb, boolean, text);

-- As 20261227200000_advance_turn.sql wrote it, plus `p_season`: the season
-- this turn takes its player into, null for a plain turn. It is a target and
-- not a mere « next one »: a phone that shows a season somebody has corrected
-- since is refused (BMTRN) instead of opening the wrong one. A turn that has
-- already opened a season never opens another.
create or replace function public.advance_turn(
  p_game      uuid,
  p_from      jsonb,
  p_turn      jsonb,
  p_next      jsonb,
  p_passing   boolean default false,
  p_phase_key text    default null,
  p_season    int     default null
)
  returns void
  language plpgsql
  security invoker
  set search_path to ''
as $$
declare
  game record;
begin
  select g.status, g.round, g.turn, g.stage, g.phase, g.current_player_id
    into game
    from public.games g
   where g.id = p_game
     for update;

  if not found then
    -- Locking asks for the right to update, which depends on the status: a
    -- party ended meanwhile hides from a player who could still play it a
    -- second ago. He is told the turn moved, not that he may not play.
    if exists (
      select 1
        from public.games g
       where g.id = p_game
         and g.status <> 'ongoing'
    ) then
      raise exception 'game no longer played' using errcode = 'BMTRN';
    end if;

    raise exception 'game not writable' using errcode = '42501';
  end if;

  if game.status <> 'ongoing'
     or game.turn is distinct from (p_from ->> 'turn')::int
     or game.stage is distinct from (p_from ->> 'stage')::int
     or game.phase is distinct from (p_from ->> 'phase')::int
     or game.current_player_id is distinct from (p_from ->> 'player_id')::uuid
  then
    raise exception 'turn already played' using errcode = 'BMTRN';
  end if;

  -- Nobody up: there is no turn to pass, no season to open, and no turn left
  -- to close a phase with. The last pass has done both already, and would bank
  -- the phase again. A plain turn is let through: it logs nothing and names
  -- the next player, which is how a game switched to turns by turns midway
  -- picks up.
  if game.current_player_id is null
     and (p_passing or p_phase_key is not null or p_season is not null)
  then
    raise exception 'nobody is up' using errcode = 'BMTRN';
  end if;

  perform public.record_closing_turn(
    p_game, game.round, game.turn, game.stage, game.current_player_id, p_turn
  );

  if p_season is not null then
    update public.game_turns
       set opened_season = p_season
     where game_id = p_game
       and turn_no = game.turn
       and opened_season is null;

    if found then
      update public.game_players
         set season = p_season
       where game_id = p_game
         and player_id = game.current_player_id
         and season = p_season - 1;

      if not found then
        raise exception 'season already changed' using errcode = 'BMTRN';
      end if;
    elsif not exists (
      select 1
        from public.game_turns t
       where t.game_id = p_game
         and t.turn_no = game.turn
         and t.opened_season is not null
    ) then
      -- No row to remember the season by: refused rather than let the turn
      -- move on with the season left shut. The app always sends its turn.
      raise exception 'no turn to open a season with' using errcode = '22023';
    end if;
  end if;

  if p_passing then
    insert into public.game_stage_passes (game_id, player_id, stage)
    values (p_game, game.current_player_id, game.stage)
    on conflict (game_id, player_id, stage) do nothing;
  end if;

  if p_phase_key is not null then
    insert into public.game_phases as banked (
      game_id, stage, phase_key, duration_s
    )
    select p_game, game.stage, p_phase_key,
           coalesce(sum(t.duration_s + t.pause_duration_s), 0)
      from public.game_turns t
     where t.game_id = p_game
       and t.stage = game.stage
    on conflict (game_id, stage, phase_key) do update
      set duration_s = banked.duration_s + excluded.duration_s;
  end if;

  update public.games
     set turn = (p_next ->> 'turn')::int,
         round = (p_next ->> 'round')::int,
         stage = (p_next ->> 'stage')::int,
         phase = (p_next ->> 'phase')::int,
         current_player_id = (p_next ->> 'player_id')::uuid
   where id = p_game;

  -- A write that lands nowhere is refused rather than reported as done.
  if not found then
    raise exception 'game not writable' using errcode = '42501';
  end if;
end;
$$;

revoke execute on function
  public.advance_turn(uuid, jsonb, jsonb, jsonb, boolean, text, int)
  from public, anon;
grant execute on function
  public.advance_turn(uuid, jsonb, jsonb, jsonb, boolean, text, int)
  to authenticated;

-- As 20261202120000_undo_turn.sql wrote it, plus the season the turn opened:
-- its player goes back one. Unless the season was corrected by hand since to
-- an earlier one — the change was then already taken back, and taking it back
-- twice would leave the player a season short.
create or replace function public.undo_turn(p_game uuid, p_from_turn int)
  returns int
  language plpgsql
  security invoker
  set search_path to ''
as $$
declare
  game record;
  last record;
begin
  select g.status, g.turn, g.stage, g.current_player_id, g.scoring_lock
    into game
    from public.games g
   where g.id = p_game
     for update;

  if not found
     or game.status <> 'ongoing'
     or game.turn <> p_from_turn
     or game.scoring_lock is not null
     or game.current_player_id is null
  then
    return null;
  end if;

  select t.id, t.player_id, t.round, t.turn_no, t.stage, t.duration_s,
         t.opened_season
    into last
    from public.game_turns t
   where t.game_id = p_game
   order by t.turn_no desc
   limit 1;

  if not found
     or last.turn_no <> game.turn - 1
     or last.player_id is null
     or (last.stage is not null and last.stage is distinct from game.stage)
  then
    return null;
  end if;

  update public.games
     set turn = last.turn_no,
         round = last.round,
         current_player_id = last.player_id
   where id = p_game;

  -- The turn handed back may have been a pass; its player is in again.
  delete from public.game_stage_passes
   where game_id = p_game
     and player_id = last.player_id
     and stage = game.stage;

  if last.opened_season is not null then
    update public.game_players
       set season = season - 1
     where game_id = p_game
       and player_id = last.player_id
       and season >= last.opened_season
       and season > 1;
  end if;

  delete from public.game_turns where id = last.id;

  return last.duration_s;
end;
$$;

revoke execute on function public.undo_turn(uuid, int) from public, anon;
grant execute on function public.undo_turn(uuid, int) to authenticated;

-- Puts one drawn milestone on the table of a party, or takes it off. One at a
-- time, on the game row locked, rather than the whole list sent at once: two
-- phones picking together add to each other instead of the last one winning,
-- and a claim being written waits its turn (its foreign key reads that row).
--
-- Refused (BMDRW) when the draw is full, or when the one taken off has a
-- holder. Asking for what is already so changes nothing.
--
-- `security invoker`: the caller's RLS on `games` decides who may.
create or replace function public.draw_milestone(
  p_game  uuid,
  p_key   text,
  p_drawn boolean
)
  returns void
  language plpgsql
  security invoker
  set search_path to ''
as $$
declare
  drawn     jsonb;
  boardgame uuid;
  spec      jsonb;
begin
  select coalesce(g.milestone_draw, '[]'::jsonb), g.boardgame_id
    into drawn, boardgame
    from public.games g
   where g.id = p_game
     for update;

  if not found then
    raise exception 'game not writable' using errcode = '42501';
  end if;

  if (drawn ? p_key) = p_drawn then
    return;
  end if;

  if p_drawn then
    -- Waits for a removal under way (`remove_drawn_milestone`), and holds off
    -- the next one. A lock of its own: locking the boardgame's row takes the
    -- right to change it, which a player does not have.
    perform pg_advisory_xact_lock_shared(
      hashtextextended('drawn_milestones:' || boardgame, 0)
    );

    select b.milestones into spec
      from public.boardgames b
     where b.id = boardgame;

    if not exists (
      select 1
        from jsonb_array_elements(spec -> 'catalogue') entry
       where entry ->> 'key' = p_key
         and (entry ->> 'drawn')::boolean
    ) then
      raise exception 'not a drawn milestone' using errcode = 'BMDRW';
    end if;

    if jsonb_array_length(drawn) >= coalesce((spec ->> 'draw')::int, 0) then
      raise exception 'draw is full' using errcode = 'BMDRW';
    end if;

    drawn := drawn || to_jsonb(p_key);
  else
    if exists (
      select 1
        from public.game_milestones m
       where m.game_id = p_game
         and m.milestone_key = p_key
    ) then
      raise exception 'milestone already claimed' using errcode = 'BMDRW';
    end if;

    drawn := drawn - p_key;
  end if;

  update public.games set milestone_draw = drawn where id = p_game;

  if not found then
    raise exception 'game not writable' using errcode = '42501';
  end if;
end;
$$;

revoke execute on function public.draw_milestone(uuid, text, boolean)
  from public, anon;
grant execute on function public.draw_milestone(uuid, text, boolean)
  to authenticated;

-- The list of drawn milestones kept on a game: one added, put right or taken
-- out at a time, on the boardgame's row locked. Sending the catalogue back
-- whole would drop what another phone changed meanwhile.
--
-- Only entries marked "drawn" are ever touched, so never Everdell's basic
-- events nor anything of Terraforming Mars.
--
-- `security invoker`: the policy and the trigger on `boardgames` decide who
-- may, as for any change to how a game is scored (`boardgames.updateScoring`).

-- Adds one. A key or a name already there is a unique violation (23505): it is
-- the same milestone typed twice.
create or replace function public.add_drawn_milestone(
  p_boardgame uuid,
  p_key       text,
  p_label     text,
  p_hint      text,
  p_points    int
)
  returns void
  language plpgsql
  security invoker
  set search_path to ''
as $$
declare
  listed jsonb;
begin
  if p_key = '' or length(p_label) not between 1 and 60
     or length(p_hint) > 200 or p_points not between 0 and 99
  then
    raise exception 'milestone out of bounds' using errcode = '22023';
  end if;

  select b.milestones -> 'catalogue'
    into listed
    from public.boardgames b
   where b.id = p_boardgame
     and b.milestones ? 'draw'
     for no key update;

  if not found then
    raise exception 'boardgame not writable' using errcode = '42501';
  end if;

  if exists (
    select 1
      from jsonb_array_elements(listed) entry
     where entry ->> 'key' = p_key
        or lower(entry ->> 'label') = lower(p_label)
  ) then
    raise exception 'milestone already listed' using errcode = '23505';
  end if;

  update public.boardgames
     set milestones = jsonb_set(
       milestones,
       '{catalogue}',
       listed || jsonb_build_object(
         'key', p_key,
         'label', p_label,
         'hint', p_hint,
         'points', p_points,
         'drawn', true
       )
     )
   where id = p_boardgame;
end;
$$;

-- Puts one right: its name, its condition, its points. Its key stays, whatever
-- the name becomes: the parties that met it point at it. A claim whose points
-- were set by hand keeps them; one that follows the catalogue follows it here
-- too. A finished party's score is written on its own rows and does not move.
create or replace function public.edit_drawn_milestone(
  p_boardgame uuid,
  p_key       text,
  p_label     text,
  p_hint      text,
  p_points    int
)
  returns void
  language plpgsql
  security invoker
  set search_path to ''
as $$
declare
  listed jsonb;
begin
  if length(p_label) not between 1 and 60
     or length(p_hint) > 200 or p_points not between 0 and 99
  then
    raise exception 'milestone out of bounds' using errcode = '22023';
  end if;

  select b.milestones -> 'catalogue'
    into listed
    from public.boardgames b
   where b.id = p_boardgame
     for no key update;

  if not found then
    raise exception 'boardgame not writable' using errcode = '42501';
  end if;

  if not coalesce(
    listed @> jsonb_build_array(
      jsonb_build_object('key', p_key, 'drawn', true)
    ),
    false
  ) then
    raise exception 'not a drawn milestone' using errcode = 'BMDRW';
  end if;

  if exists (
    select 1
      from jsonb_array_elements(listed) entry
     where entry ->> 'key' <> p_key
       and lower(entry ->> 'label') = lower(p_label)
  ) then
    raise exception 'milestone already listed' using errcode = '23505';
  end if;

  update public.boardgames
     set milestones = jsonb_set(
       milestones,
       '{catalogue}',
       (
         select jsonb_agg(
           case when entry ->> 'key' = p_key
             then entry || jsonb_build_object(
               'label', p_label,
               'hint', p_hint,
               'points', p_points
             )
             else entry
           end
           order by place
         )
           from jsonb_array_elements(listed) with ordinality e(entry, place)
       )
     )
   where id = p_boardgame;
end;
$$;

-- Takes one out, as long as no party has drawn it or given it out, whatever
-- its status: refused as a reference still held (23503) otherwise.
create or replace function public.remove_drawn_milestone(
  p_boardgame uuid,
  p_key       text
)
  returns void
  language plpgsql
  security invoker
  set search_path to ''
as $$
declare
  listed jsonb;
begin
  -- The parties are looked through with the caller's own eyes: to somebody who
  -- may not see them, every milestone would look unused.
  if not public.has_permission('games.read') then
    raise exception 'parties not readable' using errcode = '42501';
  end if;

  select b.milestones -> 'catalogue'
    into listed
    from public.boardgames b
   where b.id = p_boardgame
     for no key update;

  if not found then
    raise exception 'boardgame not writable' using errcode = '42501';
  end if;

  if not coalesce(
    listed @> jsonb_build_array(
      jsonb_build_object('key', p_key, 'drawn', true)
    ),
    false
  ) then
    raise exception 'not a drawn milestone' using errcode = 'BMDRW';
  end if;

  -- A party drawing it right now is waited for, and then seen just below.
  perform pg_advisory_xact_lock(
    hashtextextended('drawn_milestones:' || p_boardgame, 0)
  );

  if exists (
    select 1
      from public.games g
     where g.boardgame_id = p_boardgame
       and (
         g.milestone_draw ? p_key
         or exists (
           select 1
             from public.game_milestones m
            where m.game_id = g.id
              and m.milestone_key = p_key
         )
       )
  ) then
    raise exception 'milestone in use' using errcode = '23503';
  end if;

  update public.boardgames
     set milestones = jsonb_set(
       milestones,
       '{catalogue}',
       (
         select coalesce(jsonb_agg(entry order by place), '[]'::jsonb)
           from jsonb_array_elements(listed) with ordinality e(entry, place)
          where entry ->> 'key' <> p_key
       )
     )
   where id = p_boardgame;
end;
$$;

revoke execute on function
  public.add_drawn_milestone(uuid, text, text, text, int),
  public.edit_drawn_milestone(uuid, text, text, text, int),
  public.remove_drawn_milestone(uuid, text)
  from public, anon;
grant execute on function
  public.add_drawn_milestone(uuid, text, text, text, int),
  public.edit_drawn_milestone(uuid, text, text, text, int),
  public.remove_drawn_milestone(uuid, text)
  to authenticated;

-- Everdell: four seasons, its four basic events, and four special ones drawn
-- each party. None of the special ones is seeded: the table types them in the
-- first time it meets them. Both updates leave alone what is already there, so
-- replaying this file never drops an event the table has added.
update public.boardgames
set stages = stages
  || '{ "seasons": ["Hiver", "Printemps", "Été", "Automne"] }'::jsonb
where name = 'Everdell'
  and stages is not null
  and not stages ? 'seasons';

update public.boardgames
set milestones = '{
  "label": "Événement",
  "points": 3,
  "max": 8,
  "draw": 4,
  "scoreKey": "evenements",
  "catalogue": [
    { "key": "base-destination", "label": "3 cartes Destination (Le Grand Tour)", "hint": "", "points": 3, "icon": "city",       "color": "#c0564f" },
    { "key": "base-voyageur",    "label": "3 cartes Voyageur",                    "hint": "", "points": 3, "icon": "leaf",       "color": "#b08a4e" },
    { "key": "base-gouvernance", "label": "3 cartes Gouvernance",                 "hint": "", "points": 3, "icon": "cards-side", "color": "#4a86c8" },
    { "key": "base-production",  "label": "4 cartes Production",                  "hint": "", "points": 3, "icon": "tree",       "color": "#4c9a5a" }
  ]
}'::jsonb
where name = 'Everdell'
  and milestones is null;

notify pgrst, 'reload schema';

-- Down (put the app back first: it calls these functions). It drops the special
-- events the table typed in, the draws and the seasons of every party:
--   update public.boardgames
--      set stages = stages - 'seasons', milestones = null
--    where name = 'Everdell';
--   drop function public.remove_drawn_milestone(uuid, text);
--   drop function public.edit_drawn_milestone(uuid, text, text, text, int);
--   drop function public.add_drawn_milestone(uuid, text, text, text, int);
--   drop function public.draw_milestone(uuid, text, boolean);
--   drop function
--     public.advance_turn(uuid, jsonb, jsonb, jsonb, boolean, text, int);
--   -- advance_turn: re-run its definition and grants from
--   -- 20261227200000_advance_turn.sql.
--   -- undo_turn: re-run its definition from 20261202120000_undo_turn.sql.
--   alter table public.games drop column milestone_draw;
--   alter table public.game_milestones drop column points;
--   alter table public.game_turns drop column opened_season;
--   alter table public.game_players drop column season;
--   notify pgrst, 'reload schema';
