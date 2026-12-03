-- « Tour précédent » hands a mistaken turn back to the player who just ended
-- it. Three rows move together — the game steps back, the turn's log row goes,
-- and a pass that turn made is lifted — so they go in one transaction, on the
-- game row locked: a second phone pressing either button waits, then finds the
-- game where the first one left it.
--
-- The turn is only handed back when it can be cleanly: the game is still on,
-- nobody is counting its points (a phone holding `scoring_lock` has stopped
-- the clock and will close the game on the turn it froze), somebody holds the
-- turn, the last row logged is the turn right behind the
-- current one, it was a player's own (not a lap played at once), and it belongs
-- to the stage being played — a generation or a manche already closed is not
-- reopened. Same rule as `undoableTurn` in `src/lib/game/turn.ts`.
--
-- `p_from_turn` is the turn the phone was showing: a phone that has fallen
-- behind steps nothing back. Returns the seconds the handed-back turn had
-- already run, or null when nothing moved.
--
-- `security invoker`, as every game write: the caller's RLS decides, exactly as
-- the three direct writes did.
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

  select t.id, t.player_id, t.round, t.turn_no, t.stage, t.duration_s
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

  delete from public.game_turns where id = last.id;

  return last.duration_s;
end;
$$;

revoke execute on function public.undo_turn(uuid, int) from public, anon;
grant execute on function public.undo_turn(uuid, int) to authenticated;

-- A turn is logged under the number the game is on, never another: a phone
-- that read the game before « Tour précédent » stepped it back would otherwise
-- log the turn it still showed — under the wrong player — and move the game on
-- from there. Refused instead, with its own SQLSTATE (BMTRN), so the app can
-- tell the phone the game moved under it.
--
-- The game row is read `for share`: a step back under way holds it, and the
-- check waits for it to land rather than reading the turn it is undoing.
-- `security invoker`: the row is read with the caller's rights, so a game he
-- cannot see is not found here and is left to the insert's own RLS.
--
-- Only the application is held to it: migrations, seeds and the service role
-- write turn logs as they please. `end_game` logs its closing turn under the
-- game's own number, so it passes.
create or replace function public.enforce_turn_sequence()
  returns trigger
  language plpgsql
  security invoker
  set search_path to ''
as $$
declare
  game record;
begin
  if current_setting('role', true) is distinct from 'authenticated' then
    return new;
  end if;

  select g.status, g.turn
    into game
    from public.games g
   where g.id = new.game_id
     for share;

  if found and game.status = 'ongoing' and game.turn <> new.turn_no then
    raise exception 'turn already played' using errcode = 'BMTRN';
  end if;

  return new;
end;
$$;

drop trigger if exists enforce_turn_sequence on public.game_turns;
create trigger enforce_turn_sequence
  before insert on public.game_turns
  for each row execute function public.enforce_turn_sequence();

-- Down:
--   drop trigger enforce_turn_sequence on public.game_turns;
--   drop function public.enforce_turn_sequence();
--   drop function public.undo_turn(uuid, int);
