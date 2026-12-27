-- A party entered after the fact is written in one go, or not at all.
--
-- The app wrote the party first, already `ended`, then its players, extensions,
-- stages and goals, one request each. A phone losing the network in between left
-- an empty finished party, counted by every statistic; a refused request was
-- tidied up by deleting the party, which most roles have no right to do.
--
-- `security invoker`, as every game write: the caller's RLS decides, exactly as
-- it did for the separate requests, which stay possible for the app versions
-- still open on the phones.
create or replace function public.create_finished_game(
  p_boardgame    uuid,
  p_mode         text,
  p_ended_at     timestamptz,
  p_players      jsonb,
  p_tie_break    jsonb default null,
  p_extensions   jsonb default '[]'::jsonb,
  p_stages       jsonb default '[]'::jsonb,
  p_stage_scores jsonb default '[]'::jsonb
)
  returns public.games
  language plpgsql
  security invoker
  set search_path to ''
as $$
declare
  game public.games;
begin
  -- Started when it ended: how long it took is the one thing nobody wrote down,
  -- and `now()` would file it under the evening it was typed in.
  insert into public.games (boardgame_id, status, mode, started_at, ended_at, tie_break)
  values (p_boardgame, 'ended', p_mode, p_ended_at, p_ended_at, p_tie_break)
  returning * into game;

  insert into public.game_players
    (game_id, player_id, seat_order, is_winner, score, score_breakdown, team)
  select game.id, p.player_id, p.seat_order, p.is_winner, round(p.score),
         p.score_breakdown, p.team
    from jsonb_to_recordset(p_players)
           as p(player_id uuid, seat_order int, is_winner boolean,
                score numeric, score_breakdown jsonb, team smallint);

  insert into public.game_extensions (game_id, extension_id, scenario_id)
  select game.id, e.extension_id, e.scenario_id
    from jsonb_to_recordset(p_extensions)
           as e(extension_id uuid, scenario_id uuid);

  insert into public.game_stages (game_id, stage, goal_key, goal_params, turns)
  select game.id, s.stage, s.goal_key, s.goal_params, s.turns
    from jsonb_to_recordset(p_stages)
           as s(stage int, goal_key text, goal_params jsonb, turns int);

  insert into public.game_stage_scores
    (game_id, stage, player_id, points, cleared, hedged)
  select game.id, s.stage, s.player_id, s.points, s.cleared, s.hedged
    from jsonb_to_recordset(p_stage_scores)
           as s(stage int, player_id uuid, points int, cleared boolean,
                hedged boolean);

  return game;
end;
$$;

revoke execute on function public.create_finished_game(uuid, text, timestamptz, jsonb, jsonb, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.create_finished_game(uuid, text, timestamptz, jsonb, jsonb, jsonb, jsonb, jsonb) to authenticated;
