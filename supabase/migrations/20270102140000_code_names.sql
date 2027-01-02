-- Code Names (Czech Games Edition, IELLO in French): two teams, nothing
-- counted, one team wins. Never played everyone for himself, and the teams may
-- be of different sizes — at five, two against three.
--
-- A team format (boardgames.team_formats) gains three optional keys for it,
-- each left out when it does not apply, so every format already stored reads
-- as it did:
--   maxPlayers — the format holds from "players" up to this many seats;
--   uneven     — teams of any size, two players at the least;
--   teamsOnly  — always in teams at these tables, no classic party to choose.
--
-- Re-runnable: the function is replaced, and the game and its FAQ are only
-- written where they do not exist.

comment on column public.boardgames.team_formats is
  'The tables this game can be played in teams at — [{ "players", "teams", '
  '"alternateSeats", "maxPlayers"?, "uneven"?, "teamsOnly"? }], teams of '
  'players / teams each; "alternateSeats" seats the teams turn about. '
  '"maxPlayers" makes the format hold from "players" up to that many seats; '
  '"uneven" allows teams of any size, two players at the least; "teamsOnly" '
  'leaves no classic party to choose. Null when the game is never played in '
  'teams.';

-- The same guard as 20261223120000, one rule apart: where the game's format for
-- this many seats is uneven, the teams need two players each rather than one
-- size. Anything in `team_formats` that does not read as such a format — null,
-- no array, a key of another type — leaves the strict rule in force. The jsonb
-- values are compared as jsonb and never cast, so nothing stored there can make
-- the end of a party fail.
create or replace function public.guard_team_mode()
  returns trigger
  language plpgsql
  security definer
  set search_path to ''
as $$
declare
  v_teams int;
  v_seats int;
  v_smallest int;
  v_largest int;
  v_uneven boolean;
begin
  if new.mode <> 'teams' then
    return new;
  end if;

  if exists (
    select 1 from public.game_players gp
     where gp.game_id = new.id and gp.team is null
  ) then
    raise exception 'team mode: a teams game is recorded with every seat on a team';
  end if;

  select count(*), sum(t.size), min(t.size), max(t.size)
    into v_teams, v_seats, v_smallest, v_largest
    from (
      select count(*) as size
        from public.game_players gp
       where gp.game_id = new.id
       group by gp.team
    ) t;

  if v_teams < 2 then
    raise exception 'team mode: a teams game has at least two teams';
  end if;

  select exists (
    select 1
      from public.boardgames b
     cross join lateral jsonb_array_elements(
       case
         when jsonb_typeof(b.team_formats) = 'array' then b.team_formats
         else '[]'::jsonb
       end
     ) as f(item)
     where b.id = new.boardgame_id
       and f.item -> 'uneven' = 'true'::jsonb
       and jsonb_typeof(f.item -> 'players') = 'number'
       and f.item -> 'players' <= to_jsonb(v_seats)
       -- Without a highest count, the format holds at "players" alone.
       and jsonb_typeof(coalesce(f.item -> 'maxPlayers', f.item -> 'players'))
           = 'number'
       and coalesce(f.item -> 'maxPlayers', f.item -> 'players')
           >= to_jsonb(v_seats)
  ) into v_uneven;

  if v_uneven then
    if v_smallest < 2 then
      raise exception 'team mode: every team of this game has at least two players';
    end if;
  elsif v_smallest <> v_largest then
    raise exception 'team mode: the teams of a game are all of one size';
  end if;

  return new;
end;
$$;

revoke execute on function public.guard_team_mode() from public, anon, authenticated;

-- The game. Everybody thinks at once and nobody's turn is timed, so it has no
-- turn settings either: no config template, like Papayoo. Nothing is counted
-- (no `scoring`): the table names the winning team. The rulebook has the table
-- play several in a row, changing Spymasters: hence `is_chainable`.
--
-- Keyed on the NAME, like Everdell: a database that already holds a Code Names
-- is left alone. Its FAQ comes with it, in the one statement: entries the
-- owner deleted since are not written back by a replay.
--
-- The rules are the French rulebook's (IELLO, 2016), in its own words for the
-- cards: Informateur, Témoin, Assassin, Nom de Code, carte Clé, Agent Double.
with game as (
  insert into public.boardgames
    (name, kind, min_players, max_players, turn_mode, is_timed,
     track_seat_stats, is_chainable, team_formats)
  select
    'Code Names',
    'competitive',
    4,
    12,
    'simultaneous',
    false,
    false,
    true,
    '[{"players":4,"maxPlayers":12,"teams":2,"alternateSeats":false,"uneven":true,"teamsOnly":true}]'::jsonb
  where not exists (
    select 1 from public.boardgames where name = 'Code Names'
  )
  returning id
)
insert into public.faq_entries (boardgame_id, kind, question, answer, sort_order)
select game.id, q.kind, q.question, q.answer, q.sort_order
from game
cross join (values
  (
    'setup',
    'Les équipes et les Maîtres-Espions',
    'Formez une équipe rouge et une équipe bleue. Chacune choisit son Maître-Espion ; les deux s''assoient du même côté de la table, leurs Agents en face.',
    1
  ),
  (
    'setup',
    'La grille de mots',
    'Mélangez les cartes Nom de Code et posez-en 25 au hasard, en 5 rangées de 5.',
    2
  ),
  (
    'setup',
    'La carte Clé',
    'Les Maîtres-Espions en piochent une au hasard et la posent sur son support, devant eux, sans choisir son sens d''après les mots. Les Agents ne doivent jamais la voir.',
    3
  ),
  (
    'setup',
    'Les tuiles et la première équipe',
    E'Chaque Maître-Espion prend les 8 tuiles de sa couleur ; les 7 Témoins et l''Assassin restent à portée des deux.\nLa couleur des lumières au bord de la carte Clé désigne l''équipe qui commence : elle reçoit aussi l''Agent Double et a donc 9 mots à trouver, contre 8 pour l''autre.',
    4
  ),
  (
    'question',
    'Comment donner un indice ?',
    E'Un seul mot et un nombre, celui des mots de la grille auxquels il se rapporte : « Basket : 2 ». Rien d''autre, ni commentaire ni mimique.\nL''indice doit porter sur le sens des mots. Sont interdits : un mot encore visible sur la table, une partie d''un mot à deviner ou un mot de la même famille, un mot qui sonne presque pareil, une traduction, une allusion à la place du mot dans la grille ou à son nombre de lettres.',
    5
  ),
  (
    'question',
    'Combien de mots peut-on toucher ?',
    E'Au moins un. Tant que les Agents touchent des mots de leur couleur, ils peuvent continuer ou s''arrêter.\nS''ils ont trouvé autant de mots que le nombre annoncé, ils peuvent en tenter un de plus, par exemple un mot manqué à un tour précédent.',
    6
  ),
  (
    'question',
    'Que se passe-t-il quand on touche un mot ?',
    E'Informateur de votre équipe : il est recouvert de votre couleur et le tour peut continuer.\nInformateur adverse : il est recouvert de la couleur adverse, ce qui fait avancer l''autre équipe, et le tour s''arrête.\nTémoin : il est recouvert et le tour s''arrête.\nAssassin : votre équipe perd aussitôt la partie.',
    7
  ),
  (
    'question',
    'Que faire si un indice est interdit ?',
    'Le tour de l''équipe s''arrête aussitôt. Avant de donner son prochain indice, l''autre équipe peut en plus recouvrir un de ses propres mots.',
    8
  ),
  (
    'question',
    'Quand la partie se termine-t-elle ?',
    E'Dès que tous les Informateurs d''une équipe sont trouvés : cette équipe gagne, même si c''est l''adversaire qui a touché le dernier.\nOu dès qu''une équipe touche l''Assassin : c''est l''autre qui gagne.',
    9
  )
) as q (kind, question, answer, sort_order);

notify pgrst, 'reload schema';

-- Down (put the app back first: an older one offers no teams at five). It fails
-- on purpose once a party of Code Names is recorded — the parties hang off the
-- game:
--   delete from public.boardgames where name = 'Code Names';
--   -- guard_team_mode and the comment on boardgames.team_formats: re-run their
--   -- definitions, and the function's revoke, from 20261223120000_team_mode.sql.
--   notify pgrst, 'reload schema';
