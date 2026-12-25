-- Everdell played the way its box plays: each player passes once, in autumn,
-- and is out of the game from then on; the last one to pass ends it.
--
-- Built on the generations of Terraforming Mars (`advance: "pass"`), with the
-- game itself as the one generation (`single`): the « Passe » button takes the
-- player out of the turn order for good, the last pass stops the game for the
-- points, and each player's turns are numbered on their own — so the turn timer
-- (45 s + 3 s a turn) grows with that player's own game, and « Tour 7 » on the
-- play screen is the turn the player up is taking.
--
-- Data only. Down:
--   update public.boardgames set stages = null where name = 'Everdell';
update public.boardgames
set stages = '{ "label": "Tour", "advance": "pass", "single": true }'::jsonb
where name = 'Everdell'
  and stages is null;
