-- « Phase terminée », the next manche and « Terminer la partie » count once,
-- as « Tour suivant » does since 20261227200000_advance_turn.sql.
--
-- Closing a phase was several requests: its seconds, added to those it held,
-- then the game's step. A lost answer then a second press, or two phones
-- pressing together, banked the phase twice; opening a manche the same way
-- skipped one. And a phone that was behind could stop a party on a turn it did
-- not show.

-- The game locked for a write, provided it is still played and stands where
-- `p_from` says: `turn`, `stage`, `phase` and `player_id`, each compared only
-- when it is there. BMTRN otherwise, and nothing is to be written.
--
-- `no key`: a lap counted at the same instant holds its `game_phases` row while
-- its foreign key waits for the game. Locked outright, the game would in turn
-- wait for that row, and one of the two presses would be thrown out.
create or replace function public.lock_game_at(p_game uuid, p_from jsonb)
  returns public.games
  language plpgsql
  security invoker
  set search_path to ''
as $$
declare
  game public.games;
begin
  select g.*
    into game
    from public.games g
   where g.id = p_game
     for no key update;

  if not found then
    -- See `advance_turn`: a party ended meanwhile hides from a player who
    -- could still write to it a second ago.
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
     or (p_from ? 'turn'
         and game.turn is distinct from (p_from ->> 'turn')::int)
     or (p_from ? 'stage'
         and game.stage is distinct from (p_from ->> 'stage')::int)
     or (p_from ? 'phase'
         and game.phase is distinct from (p_from ->> 'phase')::int)
     or (p_from ? 'player_id'
         and game.current_player_id
             is distinct from (p_from ->> 'player_id')::uuid)
  then
    raise exception 'game moved on' using errcode = 'BMTRN';
  end if;

  return game;
end;
$$;

-- Banks the phase the game is in, on top of what it already holds for the
-- stage, and moves the game to `p_next` (`round`, `stage`, `phase` and
-- `player_id`; the turn stays: none was taken).
--
-- `p_held` is what the phone knew the phase to hold. A manche played as one
-- phase leaves the game where it stands when it is banked (Phase 10), and only
-- this tells a second press from the first.
create or replace function public.close_phase(
  p_game      uuid,
  p_from      jsonb,
  p_phase_key text,
  p_duration  int,
  p_next      jsonb,
  p_held      int default null
)
  returns void
  language plpgsql
  security invoker
  set search_path to ''
as $$
declare
  game public.games;
  held int;
begin
  game := public.lock_game_at(p_game, p_from);

  select p.duration_s
    into held
    from public.game_phases p
   where p.game_id = p_game
     and p.stage = game.stage
     and p.phase_key = p_phase_key;

  if p_held is not null and coalesce(held, 0) <> p_held then
    raise exception 'phase already banked' using errcode = 'BMTRN';
  end if;

  insert into public.game_phases as banked (
    game_id, stage, phase_key, duration_s
  )
  values (p_game, game.stage, p_phase_key, p_duration)
  on conflict (game_id, stage, phase_key) do update
    set duration_s = banked.duration_s + excluded.duration_s;

  update public.games
     set round = (p_next ->> 'round')::int,
         stage = (p_next ->> 'stage')::int,
         phase = (p_next ->> 'phase')::int,
         current_player_id = (p_next ->> 'player_id')::uuid
   where id = p_game;

  if not found then
    raise exception 'game not writable' using errcode = '42501';
  end if;
end;
$$;

-- Opens the manche after `p_stage` in a game whose manches the table closes
-- itself. The manche is such a game's only unit, so the three counters move as
-- one. Only the manche is compared: its phase may have moved when it was
-- banked, which the phone need not have read back.
create or replace function public.open_stage(p_game uuid, p_stage int)
  returns void
  language plpgsql
  security invoker
  set search_path to ''
as $$
begin
  perform public.lock_game_at(p_game, jsonb_build_object('stage', p_stage));

  update public.games
     set round = round + 1,
         turn = turn + 1,
         stage = stage + 1
   where id = p_game;

  if not found then
    raise exception 'game not writable' using errcode = '42501';
  end if;
end;
$$;

-- `p_from`, new, is what the phone showed when it stopped the party: one that
-- was behind is refused (BMTRN). Left out by the version of the app before it.
-- Dropped first: a second signature would make every call ambiguous.
drop function if exists public.stop_game(uuid, jsonb);

create or replace function public.stop_game(
  p_game         uuid,
  p_closing_turn jsonb default null,
  p_from         jsonb default null
)
  returns void
  language plpgsql
  security invoker
  set search_path to ''
as $$
declare
  game public.games;
  now_status text;
begin
  select g.status
    into now_status
    from public.games g
   where g.id = p_game
     for no key update;

  if not found or now_status <> 'ongoing' then
    raise exception 'game already stopped' using errcode = 'BMEND';
  end if;

  game := public.lock_game_at(p_game, coalesce(p_from, '{}'::jsonb));

  perform public.record_closing_turn(
    p_game, game.round, game.turn, game.stage, game.current_player_id,
    p_closing_turn
  );

  update public.games
     set status = 'scoring',
         ended_at = now()
   where id = p_game;
end;
$$;

revoke execute on function public.lock_game_at(uuid, jsonb) from public, anon;
revoke execute on function public.close_phase(uuid, jsonb, text, int, jsonb, int)
  from public, anon;
revoke execute on function public.open_stage(uuid, int) from public, anon;
revoke execute on function public.stop_game(uuid, jsonb, jsonb)
  from public, anon;
grant execute on function public.lock_game_at(uuid, jsonb) to authenticated;
grant execute on function public.close_phase(uuid, jsonb, text, int, jsonb, int)
  to authenticated;
grant execute on function public.open_stage(uuid, int) to authenticated;
grant execute on function public.stop_game(uuid, jsonb, jsonb)
  to authenticated;

notify pgrst, 'reload schema';

-- Down (put the app back first: it calls these functions):
--   drop function public.close_phase(uuid, jsonb, text, int, jsonb, int);
--   drop function public.open_stage(uuid, int);
--   drop function public.stop_game(uuid, jsonb, jsonb);
--   drop function public.lock_game_at(uuid, jsonb);
--   -- stop_game(uuid, jsonb): re-run its definition and grants from
--   -- 20261205120000_scores_pending.sql.
