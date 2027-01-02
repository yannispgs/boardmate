-- Cerbère (Pierre Buty, La Boîte de Jeu), and the kind of ending it needs: a
-- party one of two camps wins, where a player may have changed camp on the way.
--
-- The notion is data any game may carry, not a case made for one title:
--   boardgames.end_camps    the camps that can win, and the fates a player can
--                           meet, each belonging to a camp or to none;
--   game_players.end_fate   the fate this player met.
-- The winners stay what every screen and statistic reads, `is_winner`: the app
-- marks those whose fate belongs to the winning camp.
--
-- Additive: an app from before this migration sends no `fate` and records a
-- party exactly as it did. No policy, role, grant or signature is changed: both
-- columns are written by the two functions below, as their caller, like the
-- score beside them. `end_camps` falls under `boardgames.updateScoring`, as any
-- column `enforce_boardgame_scoring_permission` does not name.

alter table public.boardgames
  add column if not exists end_camps jsonb;

alter table public.game_players
  add column if not exists end_fate text;

comment on column public.boardgames.end_camps is
  'The camps a party can be won by, as { "camps": [{ "key", "label", "title", '
  '"mayBeEmpty", "hint" }], "fates": [{ "key", "label", "camp", "onlyIfWon", '
  '"teases" }] }. "mayBeEmpty" is a camp that can win with nobody in it; "hint" is '
  'said to the table while it names the fates under that camp; "onlyIfWon" '
  'offers a fate only when its camp wins; "teases" are the texts the end '
  'screen picks one of, {name} being the player. Null for every game not won '
  'by a camp.';
comment on column public.game_players.end_fate is
  'The fate this player met, by its key in boardgames.end_camps. Null in a '
  'game without camps, or ended by an app that did not ask.';

-- As 20261205120000_scores_pending.sql wrote it, plus the optional `fate` of
-- each element of `p_scores` (its `score` is then null).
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
           score_breakdown = s.breakdown,
           end_fate = s.fate
      from jsonb_to_recordset(p_scores)
             as s(player_id uuid, score numeric, breakdown jsonb, fate text)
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

-- As 20261227170000_create_finished_game.sql wrote it, plus the optional `fate`
-- of each element of `p_players`.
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
    (game_id, player_id, seat_order, is_winner, score, score_breakdown, team,
     end_fate)
  select game.id, p.player_id, p.seat_order, p.is_winner, round(p.score),
         p.score_breakdown, p.team, p.fate
    from jsonb_to_recordset(p_players)
           as p(player_id uuid, seat_order int, is_winner boolean,
                score numeric, score_breakdown jsonb, team smallint,
                fate text);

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

-- Nothing at all when a game of this name already exists, entered by hand or
-- by a first run: the template and the FAQ hang off the row created here, in
-- one statement, so the migration replays cleanly.
--
-- Rules read from the publisher's booklet. Turns go clockwise until the boat
-- leaves or Cerbère has won, which nothing in them counts in laps: no
-- `round_limit`. No points either, hence no `scoring`.
--
-- Cerbère can win with no player on its side (`mayBeEmpty`): the party may stop
-- on the very first capture, and whoever that capture takes loses.
--
-- The timer is a constant minute, i.e. `turnBaseS` alone: a turn is one Action
-- card, plus one Survie or Trahison card at most.
--
-- The FAQ holds the setup steps, then what a table asks in the middle of a
-- party.
with created as (
  insert into public.boardgames
    (name, kind, min_players, max_players, avg_duration_min, turn_mode,
     is_timed, track_seat_stats, turn_count_varies, tags, end_camps)
  select
    'Cerbère', 'competitive', 3, 7, 45, 'sequential',
    true, false, false, array[]::text[],
    '{
      "camps": [
        { "key": "adventurers", "label": "Les aventuriers", "title": "Victoire des aventuriers" },
        { "key": "cerberus", "label": "Les Cerbères", "title": "Victoire des Cerbères", "mayBeEmpty": true, "hint": "Un joueur dont la capture met fin à la partie a perdu." }
      ],
      "fates": [
        { "key": "escaped", "label": "Échappé", "camp": "adventurers", "onlyIfWon": true },
        { "key": "cerberus", "label": "Cerbère", "camp": "cerberus" },
        {
          "key": "late_cerberus",
          "label": "Cerbère de la dernière heure",
          "camp": "cerberus",
          "onlyIfWon": true,
          "teases": [
            "{name} n''a pas joué un seul tour côté Cerbère, mais réclame quand même sa part de croquettes.",
            "Trois têtes, zéro tour de garde : {name} gagne au flair.",
            "{name} a mis le collier juste à temps pour la photo de famille.",
            "Cerbère a fait tout le travail, {name} vient juste pour les caresses."
          ]
        },
        { "key": "lost", "label": "Perdu", "camp": null }
      ]
    }'::jsonb
  where not exists (
    select 1 from public.boardgames where name = 'Cerbère'
  )
  returning id
),
template as (
  insert into public.config_templates (boardgame_id, fields)
  select c.id, '[
      { "key": "turnBaseS", "label": "Durée de base (s)", "type": "integer", "min": 5, "max": 600, "default": 60 }
    ]'::jsonb
  from created c
)
insert into public.faq_entries
  (boardgame_id, kind, question, answer, sort_order)
select c.id, q.kind, q.question, q.answer, q.sort_order
from created c
cross join (values
  (
    'setup',
    'Le plateau',
    E'Aligner le plateau de Départ, 2 plateaux intermédiaires au choix et le plateau de Fin. Plus ils portent de crânes, plus la partie est difficile.\n\nPoser Cerbère dans son antre, et les 3 Barques (1, 2 et 3 places) mélangées face cachée sur le plateau de Fin.',
    1
  ),
  (
    'setup',
    'Les joueurs',
    E'Chacun choisit un Aventurier, pose son pion sur les Portes des Enfers et prend ses cartes Action, côté Aventurier visible.\n\nMélanger les cartes Survie et les cartes Trahison en deux pioches.',
    2
  ),
  (
    'setup',
    'Le dé de vitesse et la piste de Rage',
    E'Poser le dé de Vitesse sur la case de la piste de Rage qui porte le nombre de joueurs, sur la face 3. Pour plus de difficulté, commencer sur une face plus haute (jusqu''à 6) ; à 3 joueurs, commencer au moins à 5.\n\nPlacer les pions Aventurier inutilisés sur les cases libres à gauche du dé. Qui a été le plus gentil récemment commence, puis on joue dans le sens horaire.',
    3
  ),
  (
    'question',
    'Que fait-on à son tour ?',
    E'1. Jouer une carte Action, obligatoirement, et en payer le coût.\n2. Avant ou après, jouer au plus une carte Survie (Aventurier) ou Trahison (Cerbère).\n\nÀ la fin du tour :\n• si la Barque est pleine, les Aventuriers à bord gagnent\n• sinon, si le dé de Vitesse est sur la case Chasse, Cerbère part en chasse',
    1
  ),
  (
    'question',
    'Comment se passe une chasse ?',
    'Cerbère avance du nombre de cases indiqué par le dé. Il s''arrête sur la première case occupée par des Aventuriers et les capture tous. S''il n''attrape personne, le dé augmente de 1 (8 au plus) et revient sur la première case libre de la piste de Rage.',
    2
  ),
  (
    'question',
    'Qui devient Cerbère quand il est capturé ?',
    E'Le pion capturé va sur la case libre la plus à gauche de la piste de Rage. Si c''est une case sombre, le joueur devient Cerbère :\n• défausser ses cartes Survie\n• reprendre ses cartes Action, côté Cerbère\n• piocher 2 cartes Trahison si la capture a eu lieu sur les Portes des Enfers ou avant, 1 seule si c''est plus loin sur le plateau de Départ\n\nSur une case claire, ou s''il est capturé sur le plateau de Fin, le joueur a perdu et ne joue plus. Les deux derniers Aventuriers ne peuvent donc jamais devenir Cerbère.',
    3
  ),
  (
    'question',
    'Et si plusieurs Aventuriers sont capturés ensemble ?',
    'Le joueur actif choisit l''ordre dans lequel leurs pions vont sur la piste de Rage. Ensuite, Cerbère recule jusqu''à la dernière case marquée de son symbole qu''il a passée, et le dé revient sur la case du nombre d''Aventuriers restants, à sa valeur de départ.',
    4
  ),
  (
    'question',
    'Comment fonctionne la Barque ?',
    'Dès qu''un Aventurier atteint le plateau de Fin, on révèle la Barque du premier emplacement et on écarte les deux autres. Elle ne part que pleine, à la fin du tour d''un joueur. Si elle est pleine, on s''arrête sur la case d''avant ; si on est repoussé, on en descend.',
    5
  ),
  (
    'question',
    'Qui gagne, qui perd ?',
    E'Les Aventuriers gagnent quand la Barque part pleine : ceux qui sont à bord gagnent, tous les autres perdent, Cerbères compris.\n\nCerbère gagne quand il ne reste plus assez d''Aventuriers pour remplir la Barque : tous les joueurs devenus Cerbère gagnent, les autres perdent.\n\nAttention : ceux dont la capture met fin à la partie ne deviennent pas Cerbère. Ils perdent.',
    6
  )
) as q (kind, question, answer, sort_order);

-- Down — run as one block. It stops, and undoes what it did, while a fate is
-- recorded (dropping the column would lose how those parties ended), while
-- another game has camps, or while a party of Cerbère exists (on delete
-- restrict). The template and the FAQ go with the game (on delete cascade); a
-- Cerbère entered by hand, which has no camps, stays:
--   begin;
--   do $down$ begin
--     if exists (select 1 from public.game_players where end_fate is not null)
--     then raise exception 'fates are recorded: nothing dropped'; end if;
--     if exists (select 1 from public.boardgames
--                 where end_camps is not null and name <> 'Cerbère')
--     then raise exception 'another game has camps: nothing dropped'; end if;
--   end $down$;
--   delete from public.boardgames
--    where name = 'Cerbère' and end_camps is not null;
--   -- end_game: re-run its definition from 20261205120000_scores_pending.sql;
--   -- create_finished_game: from 20261227170000_create_finished_game.sql;
--   -- both BEFORE the columns go, as their bodies name `end_fate`.
--   alter table public.game_players drop column end_fate;
--   alter table public.boardgames drop column end_camps;
--   commit;
