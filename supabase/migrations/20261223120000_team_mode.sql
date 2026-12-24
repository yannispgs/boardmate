-- Parties played in teams (Symbiose at four: two against two).
--
-- A party is `classic` — everyone for himself, as every party so far — or
-- `teams`: each seat belongs to a team, numbered from 1, and the teams are of
-- one size. Set at launch and never changed afterwards; the winners are still
-- worked out by the app and handed to `end_game`, whose signature stays.
--
-- Non-destructive: every party already in the books is `classic`, every seat
-- on no team, every boardgame offers no team format. The way back is
-- docs/superpowers/plans/2026-12-23-mode-equipe-down.sql.
--
-- Re-runnable: every column, constraint and trigger is guarded, every function
-- replaced, and the data updates write the same values twice over.

alter table public.games
  add column if not exists mode text not null default 'classic';

-- Named as Postgres names an inline check, so a base that ran the first version
-- of this migration is recognised as already constrained.
do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.games'::regclass and conname = 'games_mode_check'
  ) then
    alter table public.games
      add constraint games_mode_check check (mode in ('classic', 'teams'));
  end if;
end
$$;

comment on column public.games.mode is
  '''classic'' (everyone for himself) or ''teams'' (every seat on a team, '
  'game_players.team). Set at launch, never changed.';

alter table public.game_players
  add column if not exists team smallint null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.game_players'::regclass
       and conname = 'game_players_team_check'
  ) then
    alter table public.game_players
      add constraint game_players_team_check check (team is null or team >= 1);
  end if;
end
$$;

comment on column public.game_players.team is
  'The team this seat played in, numbered from 1, for a ''teams'' game; null '
  'in a ''classic'' one (guard_seat_team).';

alter table public.boardgames
  add column if not exists team_formats jsonb null;

comment on column public.boardgames.team_formats is
  'The tables this game can be played in teams at — [{ "players", "teams", '
  '"alternateSeats" }], teams of players / teams each; "alternateSeats" seats '
  'the teams turn about. Null when the game is never played in teams.';

-- A seat's team agrees with its party's mode: on a team in a `teams` party,
-- on none in a `classic` one. And it is set once, with the seat: the teams are
-- frozen from the launch, so an update that changes a team is refused — a
-- swap would unbalance a party already recorded. Held for every writer, the
-- service role included — a half-teamed party reads as nonsense in the stats
-- whoever wrote it; a one-off script reclassifying parties disables the
-- trigger inside its own transaction. Definer, so the party's mode is read
-- whatever the writer may see.
create or replace function public.guard_seat_team()
  returns trigger
  language plpgsql
  security definer
  set search_path to ''
as $$
declare
  v_mode text;
begin
  if tg_op = 'UPDATE' then
    if new.team is distinct from old.team then
      raise exception 'team mode: a seat''s team is set once, at launch';
    end if;

    return new;
  end if;

  select g.mode into v_mode from public.games g where g.id = new.game_id;

  -- An unknown game is the foreign key's to refuse.
  if not found then
    return new;
  end if;

  if v_mode = 'teams' and new.team is null then
    raise exception 'team mode: every seat of a teams game is on a team';
  end if;

  if v_mode = 'classic' and new.team is not null then
    raise exception 'team mode: a classic game seats nobody on a team';
  end if;

  return new;
end;
$$;

-- A trigger function, never called directly: nobody needs to execute it (a
-- trigger fires whatever its writer's EXECUTE right).
revoke execute on function public.guard_seat_team() from public, anon, authenticated;

drop trigger if exists guard_seat_team on public.game_players;
create trigger guard_seat_team
  before insert or update of team on public.game_players
  for each row execute function public.guard_seat_team();

-- A party's mode is set once, at launch, like its teams: switching it would
-- leave its seats on the wrong side of `guard_seat_team`.
create or replace function public.freeze_game_mode()
  returns trigger
  language plpgsql
  security invoker
  set search_path to ''
as $$
begin
  raise exception 'team mode: a game''s mode is set once, at launch';
end;
$$;

drop trigger if exists freeze_game_mode on public.games;
create trigger freeze_game_mode
  before update of mode on public.games
  for each row
  when (old.mode is distinct from new.mode)
  execute function public.freeze_game_mode();

-- A `teams` party goes into the books only whole: every seat on a team, at
-- least two teams, all of one size. Checked as it ends (`end_game` writes the
-- status), once its seats can no longer change.
--
-- A party entered after the fact never goes through this check: it is inserted
-- already ended, then its players in separate requests, so no point in time
-- would see it whole. Team balance on that path stays checked by the app (the
-- launch form's `teamsAreValid`), by choice.
create or replace function public.guard_team_mode()
  returns trigger
  language plpgsql
  security definer
  set search_path to ''
as $$
declare
  v_teams int;
  v_smallest int;
  v_largest int;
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

  select count(*), min(t.size), max(t.size)
    into v_teams, v_smallest, v_largest
    from (
      select count(*) as size
        from public.game_players gp
       where gp.game_id = new.id
       group by gp.team
    ) t;

  if v_teams < 2 then
    raise exception 'team mode: a teams game has at least two teams';
  end if;

  if v_smallest <> v_largest then
    raise exception 'team mode: the teams of a game are all of one size';
  end if;

  return new;
end;
$$;

revoke execute on function public.guard_team_mode() from public, anon, authenticated;

drop trigger if exists guard_team_mode on public.games;
create trigger guard_team_mode
  before update of status on public.games
  for each row
  when (new.status = 'ended')
  execute function public.guard_team_mode();

-- Symbiose at four, two against two, the teams seated turn about. Its left and
-- right columns score against the neighbours — in teams, against the partner's
-- board only, which the sheet recalls on those two lines.
--
-- Read by key (the editor's own, see newEditorKey), every other line and the
-- rest of the spec left as they are. A base without Symbiose changes nothing.
update public.boardgames
set team_formats = '[{"players":4,"teams":2,"alternateSeats":true}]'::jsonb
where name = 'Symbiose';

-- Only a sheet that is an array is read: the CASE decides it before the
-- elements are, which a WHERE does not promise (its conditions run in any
-- order). An empty sheet aggregates to null, and keeps the row as it was.
update public.boardgames b
set scoring = case
  when jsonb_typeof(b.scoring -> 'sheet') = 'array' then coalesce(
    jsonb_set(
      b.scoring,
      '{sheet}',
      (
        select jsonb_agg(
          case
            when item ->> 'key' in ('6a718a04', '1d5563a6')
              then item || jsonb_build_object(
                'teamNote',
                'En équipe, ces cartes se comptent sur le plateau du coéquipier uniquement'
              )
            else item
          end
          order by ord
        )
        from jsonb_array_elements(b.scoring -> 'sheet') with ordinality as s(item, ord)
      )
    ),
    b.scoring
  )
  else b.scoring
end
where b.name = 'Symbiose';

-- The two keys were read on production, but a sheet rewritten since would make
-- the update above change nothing without a word. Said out loud, not refused:
-- a dev or local base may have no Symbiose at all, and the rest of the
-- migration stands without the reminder.
do $$
begin
  if exists (select 1 from public.boardgames where name = 'Symbiose')
    and not exists (
      select 1
      from public.boardgames b,
        jsonb_array_elements(
          case
            when jsonb_typeof(b.scoring -> 'sheet') = 'array'
              then b.scoring -> 'sheet'
            else '[]'::jsonb
          end
        ) as s(item)
      where b.name = 'Symbiose'
        and item ->> 'key' in ('6a718a04', '1d5563a6')
    )
  then
    raise notice 'team mode: Symbiose has neither sheet key 6a718a04 nor 1d5563a6, its teamNote was not set';
  end if;
end
$$;
