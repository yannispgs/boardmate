-- Everdell, asked for by the table on 2026-12-24.
--
-- Scored once, at the end, off the box's score pad: the base points printed on
-- the cards in the city, the point tokens gathered, the bonus of the
-- prosperity (purple) cards, the journey, and the events achieved. Only the
-- base box — the expansions' pearls, wonders or garlands add lines the table
-- can add later in the editor.
--
-- Players leave the game one by one, each on passing in autumn, so the
-- number of turns differs between them: `turn_count_varies`.
--
-- Tie-break, as the rulebook writes it: the most events achieved, then the
-- most resources left over.
--
-- Keyed on the NAME, like Smallworld: a database that already holds an
-- Everdell (entered by hand) is left alone, so the migration replays cleanly.
insert into public.boardgames
  (name, kind, min_players, max_players, turn_mode, is_timed,
   track_seat_stats, turn_count_varies, tags, scoring)
select
  'Everdell',
  'competitive',
  1,
  4,
  'sequential',
  true,
  false,
  true,
  array[]::text[],
  '{
    "timing": "final",
    "entry": "categories",
    "winCondition": { "type": "highest" },
    "allowNegative": false,
    "stopCondition": null,
    "sheet": [
      { "key": "cartes", "label": "Cartes (points de base)" },
      { "key": "jetonsPoint", "label": "Jetons point" },
      { "key": "prosperite", "label": "Bonus de prospérité" },
      { "key": "voyage", "label": "Voyage" },
      { "key": "evenements", "label": "Événements (de base et spéciaux)" }
    ],
    "tieBreak": [
      {
        "key": "eventsAchieved",
        "label": "Le plus d''événements réalisés",
        "help": "Événements de base et spéciaux réalisés par chaque joueur à égalité.",
        "source": "ask",
        "direction": "highest"
      },
      {
        "key": "resourcesLeft",
        "label": "Le plus de ressources restantes",
        "help": "Brindilles, résine, cailloux et baies encore en réserve.",
        "source": "ask",
        "direction": "highest"
      }
    ]
  }'::jsonb
where not exists (
  select 1 from public.boardgames where name = 'Everdell'
);

-- Turn timer: 45 s + 3 s / tour, capped at 120 s — a turn is one worker or one
-- card, but the city grows and the choices with it, as in Forêt Mixte.
insert into public.config_templates (boardgame_id, fields)
select b.id, '[
    { "key": "turnBaseS", "label": "Durée de base (s)", "type": "integer", "min": 5, "max": 600, "default": 45 },
    { "key": "turnStepS", "label": "Augmentation par tour (s)", "type": "integer", "min": 0, "max": 120, "default": 3 },
    { "key": "turnMaxS", "label": "Durée max (s)", "type": "integer", "min": 5, "max": 900, "default": 120 }
  ]'::jsonb
from public.boardgames b
where b.name = 'Everdell'
  and not exists (
    select 1 from public.config_templates c where c.boardgame_id = b.id
  );
