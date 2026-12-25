-- Correcting a finished party's time — its turns' lengths, the phase rows that
-- bank them, and its dates — in ONE transaction.
--
-- Written row by row from the phone, a correction cut short by the network
-- would leave half the turns scaled and half not: a « Temps de jeu » that is
-- neither the old one nor the one typed, and a second try that scales the mix.
-- Here it lands whole or not at all.
--
-- SECURITY INVOKER: nothing is widened. Every UPDATE goes through the existing
-- policies (`games_update`, `game_turns_update`, `game_phases_update`: a
-- finished party needs `games.updateDone`). A row those policies hide updates
-- nothing, and that is refused rather than reported as done.
--
-- Down:
--   drop function public.correct_party_time(uuid, jsonb, jsonb, jsonb);
create or replace function public.correct_party_time(
  p_game uuid,
  p_turns jsonb,
  p_phases jsonb,
  p_dates jsonb
)
returns void
language plpgsql
security invoker
set search_path to ''
as $$
declare
  item jsonb;
begin
  if not exists (
    select 1 from public.games g where g.id = p_game and g.status = 'ended'
  ) then
    raise exception 'game not ended' using errcode = 'BMEND';
  end if;

  for item in select * from jsonb_array_elements(coalesce(p_turns, '[]'::jsonb))
  loop
    update public.game_turns
       set duration_s = (item->>'durationS')::int,
           overtime_s = (item->>'overtimeS')::int
     where game_id = p_game
       and id = (item->>'id')::uuid;

    if not found then
      raise exception 'turn not corrected' using errcode = '42501';
    end if;
  end loop;

  for item in select * from jsonb_array_elements(coalesce(p_phases, '[]'::jsonb))
  loop
    update public.game_phases
       set duration_s = (item->>'durationS')::int
     where game_id = p_game
       and stage = (item->>'stage')::int
       and phase_key = item->>'phaseKey';

    if not found then
      raise exception 'phase not corrected' using errcode = '42501';
    end if;
  end loop;

  if p_dates is not null and p_dates <> 'null'::jsonb then
    update public.games
       set started_at = (p_dates->>'startedAt')::timestamptz,
           play_started_at = (p_dates->>'playStartedAt')::timestamptz,
           ended_at = (p_dates->>'endedAt')::timestamptz
     where id = p_game;

    if not found then
      raise exception 'dates not corrected' using errcode = '42501';
    end if;
  end if;
end;
$$;

revoke all on function public.correct_party_time(uuid, jsonb, jsonb, jsonb)
  from public, anon;
grant execute on function public.correct_party_time(uuid, jsonb, jsonb, jsonb)
  to authenticated;
