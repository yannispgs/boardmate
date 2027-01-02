-- Pandemic (Matt Leacock, Z-Man Games), asked for by the table on 2027-01-01.
--
-- Cooperative: the table wins or loses together, with no points — so no
-- `scoring`, and the game ends on « Victoire commune » or « Défaite ». Played
-- in turns, clockwise, until the fourth cure or one of the three defeats:
-- nothing in the rules fixes the number of turns, hence no `round_limit`.
--
-- Rules read from the publisher's booklet. Who starts is the one point its
-- editions disagree on, so the setup steps leave it to the box on the table.
--
-- Keyed on the NAME, like Everdell: a database that already holds the game
-- (entered by hand) is left alone, so the migration replays cleanly.
insert into public.boardgames
  (name, kind, min_players, max_players, turn_mode, is_timed,
   track_seat_stats, turn_count_varies, tags)
select
  'Pandemic', 'cooperative', 2, 4, 'sequential', true, false, false,
  array[]::text[]
where not exists (
  select 1 from public.boardgames where name = 'Pandemic'
);

-- The difficulty is the number of Epidemic cards shuffled in: it is kept with
-- the party, so a defeat can be read for what it was. Then a constant 2-minute
-- timer, i.e. `turnBaseS` alone: the box announces 45 minutes, for some 24
-- turns at most (59 player cards drawn two by two).
insert into public.config_templates (boardgame_id, fields)
select b.id, '[
    {
      "key": "difficulty",
      "label": "Difficulté",
      "type": "enum",
      "options": [
        { "value": "introductory", "label": "Initiation (4 Épidémies)" },
        { "value": "standard", "label": "Standard (5 Épidémies)" },
        { "value": "heroic", "label": "Héroïque (6 Épidémies)" }
      ],
      "default": "introductory"
    },
    { "key": "turnBaseS", "label": "Durée de base (s)", "type": "integer", "min": 5, "max": 600, "default": 120 }
  ]'::jsonb
from public.boardgames b
where b.name = 'Pandemic'
  and not exists (
    select 1 from public.config_templates c where c.boardgame_id = b.id
  );

-- The setup steps, then what a table asks in the middle of a party.
insert into public.faq_entries
  (boardgame_id, kind, question, answer, sort_order)
select b.id, q.kind, q.question, q.answer, q.sort_order
from public.boardgames b
cross join (values
  (
    'setup',
    'Le plateau',
    E'Une station de recherche à Atlanta. Marqueur d''éclosions sur 0, marqueur de vitesse de propagation sur la première case (2). Les cubes de maladie triés par couleur à côté du plateau.',
    1
  ),
  (
    'setup',
    'Les joueurs',
    E'Chacun reçoit une carte Rôle au hasard et pose son pion à Atlanta.\n\nMettre les cartes Épidémie de côté, mélanger les autres cartes Joueur et distribuer :\n• à 2 joueurs : 4 cartes chacun\n• à 3 joueurs : 3 cartes\n• à 4 joueurs : 2 cartes',
    2
  ),
  (
    'setup',
    'Les cartes Épidémie',
    E'Séparer le reste des cartes Joueur en paquets aussi égaux que possible : 4 (Initiation), 5 (Standard) ou 6 (Héroïque). Mélanger une carte Épidémie dans chacun, puis empiler les paquets, les plus gros au-dessus.',
    3
  ),
  (
    'setup',
    'Les premières infections',
    E'Mélanger les cartes Propagation et en révéler 9 :\n• 3 cubes sur chacune des 3 premières villes\n• 2 cubes sur chacune des 3 suivantes\n• 1 cube sur chacune des 3 dernières\n\nCes 9 cartes forment la défausse. Le premier joueur est désigné selon la règle de votre édition.',
    4
  ),
  (
    'question',
    'Que fait-on à son tour ?',
    E'Dans l''ordre :\n1. 4 actions\n2. piocher 2 cartes Joueur\n3. révéler autant de cartes Propagation que la vitesse de propagation, et poser 1 cube sur chaque ville',
    1
  ),
  (
    'question',
    'Que se passe-t-il quand on pioche une Épidémie ?',
    E'1. Avancer d''une case le marqueur de vitesse de propagation.\n2. Prendre la carte du DESSOUS de la pioche Propagation : 3 cubes sur cette ville, puis défausser la carte.\n3. Mélanger la défausse Propagation et la poser SUR la pioche.',
    2
  ),
  (
    'question',
    'Quand y a-t-il éclosion ?',
    'Quand une ville qui a déjà 3 cubes d''une couleur devrait en recevoir un 4ᵉ de cette couleur. On ne le pose pas : chaque ville voisine reçoit 1 cube de cette couleur, et le marqueur d''éclosions avance d''une case. Une voisine déjà à 3 cubes éclot à son tour, mais une même ville n''éclot qu''une fois par réaction en chaîne.',
    3
  ),
  (
    'question',
    'Combien de cartes peut-on garder en main ?',
    '7. Au-delà, on défausse tout de suite les cartes de son choix, ou on joue une carte Événement.',
    4
  ),
  (
    'question',
    'Quand gagne-t-on, quand perd-on ?',
    E'Gagné : dès que les 4 remèdes sont découverts, même s''il reste des cubes sur le plateau.\n\nPerdu, tous ensemble, dès que :\n• la 8ᵉ éclosion a lieu\n• il manque des cubes d''une couleur pour en poser\n• il ne reste plus assez de cartes Joueur à piocher',
    5
  )
) as q (kind, question, answer, sort_order)
where b.name = 'Pandemic'
  and not exists (
    select 1 from public.faq_entries f where f.boardgame_id = b.id
  );

-- Down — only while no party of the game exists (games reference the
-- boardgame; the delete then fails, which is the guard):
--   delete from public.faq_entries where boardgame_id =
--     (select id from public.boardgames where name = 'Pandemic');
--   delete from public.config_templates where boardgame_id =
--     (select id from public.boardgames where name = 'Pandemic');
--   delete from public.boardgames where name = 'Pandemic';
