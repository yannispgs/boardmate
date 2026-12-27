-- « Tour suivant » is all or nothing, and a turn is never logged twice.
--
-- Until now the phone sent the turn's row, the pass it made, the phase it
-- closed and the game's next step as separate requests. A network cut between
-- two of them, then a second press — or two phones pressing together — could
-- log the turn twice, bank its phase twice (`game_phases` accumulates), or
-- leave the pass behind so that every further press failed on its key. The four
-- writes now share one transaction, on the game row locked, as `undo_turn` and
-- `stop_game` already do.

-- The backstop: whatever writes it, a turn number holds one row per game.
create unique index if not exists game_turns_game_id_turn_no_key
  on public.game_turns (game_id, turn_no);

-- Redundant from here: `game_id` leads the index above.
drop index if exists public.game_turns_game_id_idx;

-- What `stop_game`, `end_game` and `advance_turn` log a turn with, looked up
-- the way the index above does: by game and turn number, whatever the round.
-- The rest is as 20261205120000_scores_pending.sql wrote it.
create or replace function public.record_closing_turn(
  p_game         uuid,
  p_round        int,
  p_turn         int,
  p_stage        int,
  p_player       uuid,
  p_closing_turn jsonb
)
  returns void
  language plpgsql
  security invoker
  set search_path to ''
as $$
begin
  if p_closing_turn is null
     or not (
       (p_closing_turn ->> 'simultaneous')::boolean
       or p_player is not null
     )
     or exists (
       select 1
         from public.game_turns t
        where t.game_id = p_game
          and t.turn_no = p_turn
     )
  then
    return;
  end if;

  insert into public.game_turns (
    game_id, player_id, blocked_by_player_id, waited_s, round, turn_no,
    stage, duration_s, pause_count, pause_duration_s, overtime_s
  )
  values (
    p_game,
    case when (p_closing_turn ->> 'simultaneous')::boolean
      then null else p_player end,
    case when (p_closing_turn ->> 'simultaneous')::boolean
      then (p_closing_turn ->> 'blocked_by_player_id')::uuid end,
    (p_closing_turn ->> 'waited_s')::int,
    p_round,
    p_turn,
    case when (p_closing_turn ->> 'staged')::boolean then p_stage end,
    (p_closing_turn ->> 'duration_s')::int,
    (p_closing_turn ->> 'pause_count')::int,
    (p_closing_turn ->> 'pause_duration_s')::int,
    (p_closing_turn ->> 'overtime_s')::int
  );
end;
$$;

-- `p_from` is the game as the phone read it before working out where it goes
-- next: `turn`, `stage`, `phase` and `player_id`. The turn number alone would
-- not do: closing a phase or changing the seats leaves it where it is. Should
-- any of them have moved, or the game no longer be played, nothing is written
-- (BMTRN).
--
-- `p_turn` is the turn's figures, in the shape `record_closing_turn` takes;
-- whose turn it was, its number, round and stage are read off the locked game
-- row, never off the phone. That function also leaves alone a row this turn
-- already has, and the pass below does the same: a version of the app from
-- before this function, cut between its requests, leaves exactly those behind,
-- and the next press must carry on from there.
--
-- `p_phase_key`, when the turns have run out, is the phase they were played in:
-- it is banked with all the stage's turns, pauses included, this one among
-- them, on top of what it already holds.
--
-- `p_next` is where the game goes: `turn`, `round`, `stage`, `phase` and
-- `player_id` (null when nobody is up). The seat arithmetic stays in the app
-- (`rotation.ts`).
--
-- `scoring_lock` is deliberately not looked at: a phone counting the points
-- does not keep the others from playing on.
--
-- `security invoker`, as every game write: the caller's RLS decides, exactly as
-- it did for the separate requests.
create or replace function public.advance_turn(
  p_game      uuid,
  p_from      jsonb,
  p_turn      jsonb,
  p_next      jsonb,
  p_passing   boolean default false,
  p_phase_key text    default null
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

  -- Nobody up: there is no turn to pass, and none left to close a phase with.
  -- The last pass has done both already, and would bank the phase again. A
  -- plain turn is let through: it logs nothing and names the next player,
  -- which is how a game switched to turns by turns midway picks up.
  if game.current_player_id is null
     and (p_passing or p_phase_key is not null)
  then
    raise exception 'nobody is up' using errcode = 'BMTRN';
  end if;

  perform public.record_closing_turn(
    p_game, game.round, game.turn, game.stage, game.current_player_id, p_turn
  );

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

revoke execute on function public.advance_turn(uuid, jsonb, jsonb, jsonb, boolean, text)
  from public, anon;
grant execute on function public.advance_turn(uuid, jsonb, jsonb, jsonb, boolean, text)
  to authenticated;

-- Down (put the app back first: it calls the function):
--   drop function public.advance_turn(uuid, jsonb, jsonb, jsonb, boolean, text);
--   create index game_turns_game_id_idx on public.game_turns (game_id);
--   drop index public.game_turns_game_id_turn_no_key;
--   -- record_closing_turn: re-run its definition from
--   -- 20261205120000_scores_pending.sql.
