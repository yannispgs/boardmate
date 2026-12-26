-- Sur les traces de Darwin (Sorry We Are French), asked for by the table on
-- 2026-12-25, with its extension Correspondances.
--
-- Played in turns, clockwise, from the holder of the Darwin pawn; the game
-- ends once everyone has laid 12 tiles, so 12 turns each: `round_limit` 12.
--
-- Scored once, at the end, off the box's score pad: the discoveries, the
-- cartography (compasses × parchments), the publications, the theories, and
-- the 2 points of the Darwin pawn.
--
-- Tie-break, as the rulebook writes it: the most points in Théories, then a
-- shared victory. Asked of the table for now — no tie-break source reads a
-- category of the sheet yet.
--
-- Keyed on the NAME, like Everdell: a database that already holds the game
-- (entered by hand) is left alone, so the migration replays cleanly.
insert into public.boardgames
  (name, kind, min_players, max_players, turn_mode, round_limit, is_timed,
   track_seat_stats, turn_count_varies, tags, scoring)
select
  'Sur les traces de Darwin',
  'competitive',
  2,
  5,
  'sequential',
  12,
  true,
  false,
  false,
  array[]::text[],
  '{
    "timing": "final",
    "entry": "categories",
    "winCondition": { "type": "highest" },
    "allowNegative": false,
    "stopCondition": null,
    "sheet": [
      { "key": "decouvertes", "label": "Découvertes" },
      { "key": "cartographie", "label": "Cartographie" },
      { "key": "publications", "label": "Publications" },
      { "key": "theories", "label": "Théories" },
      { "key": "pionDarwin", "label": "Pion Darwin" }
    ],
    "tieBreak": [
      {
        "key": "theories",
        "label": "Le plus de PV en Théories",
        "help": "Points de la ligne Théories de chaque joueur à égalité. Encore à égalité : victoire partagée.",
        "source": "ask",
        "direction": "highest"
      }
    ]
  }'::jsonb
where not exists (
  select 1 from public.boardgames where name = 'Sur les traces de Darwin'
);

-- Turn timer: 30 s + 4 s / tour, capped at 60 s — a turn is one tile taken
-- and laid, and the choices grow with the travel book; the cap holds from the
-- 9th of the 12 turns on.
insert into public.config_templates (boardgame_id, fields)
select b.id, '[
    { "key": "turnBaseS", "label": "Durée de base (s)", "type": "integer", "min": 5, "max": 600, "default": 30 },
    { "key": "turnStepS", "label": "Augmentation par tour (s)", "type": "integer", "min": 0, "max": 120, "default": 4 },
    { "key": "turnMaxS", "label": "Durée max (s)", "type": "integer", "min": 5, "max": 900, "default": 60 }
  ]'::jsonb
from public.boardgames b
where b.name = 'Sur les traces de Darwin'
  and not exists (
    select 1 from public.config_templates c where c.boardgame_id = b.id
  );

-- Correspondances changes mostly how the game plays; on the score pad it takes
-- the Darwin pawn's line away and adds the discovery tokens'.
insert into public.extensions
  (base_game_id, name, is_active, sort_order, scoring_delta)
select
  b.id,
  'Sur les traces de Darwin - Correspondances',
  true,
  0,
  '{
    "appendSheet": [{ "key": "jetonsDecouverte", "label": "Jetons découverte" }],
    "removeSheet": ["pionDarwin"]
  }'::jsonb
from public.boardgames b
where b.name = 'Sur les traces de Darwin'
  and not exists (
    select 1 from public.extensions e
    where e.name = 'Sur les traces de Darwin - Correspondances'
  );
