-- « Terminer la partie », then count the points: a party stops first and is
-- scored after, in a status of its own between `ongoing` and `ended`.
--
-- Until now the score sheet opened while the party was still `ongoing`, its
-- clock frozen under the form — the table counted the points of a party the
-- app still thought was being played. Now « Terminer la partie » records the
-- turn it stops on, sets the end time and moves the party to `scoring`; the
-- sheet is handed in from there, and only that makes it `ended`.
--
-- A party in `scoring` is still the table's: everything that decides between
-- `games.updateLive` and `games.updateDone` reads it as live. Ended, it would
-- answer to `updateDone`, which the « joueur » role does not hold — the very
-- players who just stopped the party could not score it.
--
-- Stats and records already read `ended` parties only, so a party waiting for
-- its points stays out of them without being told.

alter table public.games drop constraint games_status_check;
alter table public.games
  add constraint games_status_check
  check (status in ('ongoing', 'scoring', 'ended'));

comment on column public.games.status is
  'ongoing → scoring (stopped, points still to count) → ended.';

-- Live means « not in the books yet »: played, or stopped and being scored.
-- The name stays — every child table's policy calls it.
create or replace function public.game_is_ongoing(p_game_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    (select g.status in ('ongoing', 'scoring')
       from public.games g
      where g.id = p_game_id),
    false
  );
$$;

drop policy games_update on public.games;
create policy games_update on public.games
  for update to authenticated
  using (
    case when status in ('ongoing', 'scoring')
      then (select public.has_permission('games.updateLive'))
      else (select public.has_permission('games.updateDone'))
    end
  )
  with check (
    (select public.has_permission('games.updateLive'))
    or (select public.has_permission('games.updateDone'))
  );

-- The score form is held by one phone in either live status: a party scored
-- the old way is still `ongoing` while its form is open (manche-by-manche and
-- cooperative games skip `scoring`).
create or replace function public.claim_scoring(
  p_game      uuid,
  p_device    uuid,
  p_take_over boolean default false
)
  returns table (holder uuid, locked_at timestamptz, status text)
  language plpgsql
  security invoker
  set search_path to ''
as $$
begin
  update public.games g
     set scoring_lock      = p_device,
         -- Asking again does not restart the ten minutes the others wait.
         scoring_locked_at = case
                               when g.scoring_lock = p_device
                                 then g.scoring_locked_at
                               else now()
                             end
   where g.id = p_game
     and g.status in ('ongoing', 'scoring')
     and (
       g.scoring_lock is null
       or g.scoring_lock = p_device
       or (p_take_over and g.scoring_locked_at <= now() - interval '10 minutes')
     );

  return query
    select g.scoring_lock, g.scoring_locked_at, g.status
      from public.games g
     where g.id = p_game;
end;
$$;

create or replace function public.release_scoring(p_game uuid, p_device uuid)
  returns void
  language sql
  security invoker
  set search_path to ''
as $$
  update public.games
     set scoring_lock = null,
         scoring_locked_at = null
   where id = p_game
     and status in ('ongoing', 'scoring')
     and scoring_lock = p_device;
$$;

-- The turn a party stops on, written by whichever of `stop_game` and
-- `end_game` stops it. The caller has locked the game row and read it.
--
-- A phone that pressed « Tour suivant » just before may have recorded that
-- very turn already, its step to the next one refused once the party stopped
-- (`advanceTurn` only moves an `ongoing` party): the turn is not written twice.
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
          and t.round = p_round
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

-- « Terminer la partie »: the turn in progress is recorded, the clock stops
-- for good, and the party waits for its points. Only an `ongoing` party can
-- stop, so the second phone to press finds it stopped (BMEND).
create or replace function public.stop_game(
  p_game         uuid,
  p_closing_turn jsonb default null
)
  returns void
  language plpgsql
  security invoker
  set search_path to ''
as $$
declare
  game record;
begin
  select g.status, g.round, g.turn, g.stage, g.current_player_id
    into game
    from public.games g
   where g.id = p_game
     for update;

  if not found or game.status <> 'ongoing' then
    raise exception 'game already stopped' using errcode = 'BMEND';
  end if;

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

-- « Reprendre la partie »: the party was stopped too early. The turn it
-- stopped on is taken back off the books and handed back, so the player who
-- was up picks up where his clock stood. Returns that turn's seconds, or null
-- when the stop recorded none.
--
-- Not while another phone is filling the score sheet (BMLCK): its form would
-- vanish under it, with everything typed so far.
--
-- The turn handed back may have been a pass that landed just as the party
-- stopped: its player is in again, as `undo_turn` does.
drop function if exists public.resume_game(uuid);
create or replace function public.resume_game(p_game uuid, p_device uuid)
  returns int
  language plpgsql
  security invoker
  set search_path to ''
as $$
declare
  game    record;
  resumed record;
begin
  select g.status, g.round, g.turn, g.stage, g.scoring_lock
    into game
    from public.games g
   where g.id = p_game
     for update;

  if not found or game.status <> 'scoring' then
    raise exception 'game is not waiting for its points' using errcode = 'BMEND';
  end if;

  if game.scoring_lock is not null and game.scoring_lock <> p_device then
    raise exception 'another device is counting the points'
      using errcode = 'BMLCK';
  end if;

  delete from public.game_turns t
   where t.game_id = p_game
     and t.round = game.round
     and t.turn_no = game.turn
  returning t.duration_s, t.player_id into resumed;

  delete from public.game_stage_passes p
   where p.game_id = p_game
     and p.player_id = resumed.player_id
     and p.stage = game.stage;

  update public.games
     set status = 'ongoing',
         ended_at = null,
         scoring_lock = null,
         scoring_locked_at = null
   where id = p_game;

  return resumed.duration_s;
end;
$$;

-- A phone that has not heard of the stop yet still shows « Tour suivant »:
-- the turn it would record comes after the one the party stopped on, and is
-- refused like a turn played on a game stepped back (BMTRN), which sends that
-- phone back to the party as it now stands.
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

  if found and game.status = 'scoring' then
    raise exception 'game stopped' using errcode = 'BMTRN';
  end if;

  if found and game.status = 'ongoing' and game.turn <> new.turn_no then
    raise exception 'turn already played' using errcode = 'BMTRN';
  end if;

  return new;
end;
$$;

-- Ends a party, from `ongoing` (the games that skip `scoring`) or from
-- `scoring`. A stopped party already has its closing turn and its end time;
-- neither is written twice.
create or replace function public.end_game(
  p_game         uuid,
  p_device       uuid,
  p_winners      uuid[],
  p_scores       jsonb,
  p_tie_break    jsonb   default null,
  p_coop_won     boolean default null,
  p_closing_turn jsonb   default null
)
  returns void
  language plpgsql
  security invoker
  set search_path to ''
as $$
declare
  game     record;
  expected int;
  written  int;
begin
  -- Locks the row: a second phone ending the same party waits here, then
  -- finds it over.
  select g.status, g.round, g.turn, g.stage, g.current_player_id, g.scoring_lock
    into game
    from public.games g
   where g.id = p_game
     for update;

  if not found or game.status not in ('ongoing', 'scoring') then
    raise exception 'game already ended' using errcode = 'BMEND';
  end if;

  if game.scoring_lock is not null and game.scoring_lock <> p_device then
    raise exception 'another device is counting the points'
      using errcode = 'BMLCK';
  end if;

  if game.status = 'ongoing' then
    perform public.record_closing_turn(
      p_game, game.round, game.turn, game.stage, game.current_player_id,
      p_closing_turn
    );
  end if;

  expected := jsonb_array_length(coalesce(p_scores, '[]'::jsonb));

  if expected > 0 then
    update public.game_players gp
       set score = round(s.score),
           score_breakdown = s.breakdown
      from jsonb_to_recordset(p_scores)
             as s(player_id uuid, score numeric, breakdown jsonb)
     where gp.game_id = p_game
       and gp.player_id = s.player_id;

    get diagnostics written = row_count;

    -- A write that lands nowhere is the silence this function exists to end.
    if written <> expected then
      raise exception 'scores reached % of % players', written, expected;
    end if;
  end if;

  if p_coop_won is not null then
    update public.game_players
       set is_winner = p_coop_won
     where game_id = p_game;
  else
    expected := (select count(distinct w) from unnest(p_winners) as w);

    update public.game_players
       set is_winner = true
     where game_id = p_game
       and player_id = any (p_winners);

    get diagnostics written = row_count;

    if written <> expected then
      raise exception 'winners reached % of % players', written, expected;
    end if;
  end if;

  update public.games g
     set status = 'ended',
         ended_at = case when game.status = 'scoring'
                      then coalesce(g.ended_at, now()) else now() end,
         tie_break = p_tie_break,
         scoring_lock = null,
         scoring_locked_at = null
   where g.id = p_game;
end;
$$;

revoke execute on function public.record_closing_turn(uuid, int, int, int, uuid, jsonb) from public, anon;
revoke execute on function public.stop_game(uuid, jsonb) from public, anon;
revoke execute on function public.resume_game(uuid, uuid) from public, anon;
grant execute on function public.record_closing_turn(uuid, int, int, int, uuid, jsonb) to authenticated;
grant execute on function public.stop_game(uuid, jsonb) to authenticated;
grant execute on function public.resume_game(uuid, uuid) to authenticated;

-- Down (no party may be in `scoring`: end or resume them first):
--   drop function public.stop_game(uuid, jsonb);
--   drop function public.resume_game(uuid, uuid);
--   -- enforce_turn_sequence: re-run its definition from 20261202120000_undo_turn.sql;
--   -- end_game, claim_scoring, release_scoring: re-run their definitions
--   -- from 20261115120000_scoring_lock.sql; game_is_ongoing and the
--   -- games_update policy: from 20260813120000/20260813130000;
--   drop function public.record_closing_turn(uuid, int, int, int, uuid, jsonb);
--   alter table public.games drop constraint games_status_check;
--   alter table public.games add constraint games_status_check
--     check (status in ('ongoing', 'ended'));
