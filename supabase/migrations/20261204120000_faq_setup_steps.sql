-- Setup rules ("mise en place") live in the FAQ, beside the questions: each
-- step is an entry of its game (or extension), titled and explained like a
-- question, read first and shown on the play screen until the first turn is
-- played. `kind` tells the two apart; every entry so far is a question.
alter table public.faq_entries
  add column if not exists kind text not null default 'question';

alter table public.faq_entries
  drop constraint if exists faq_entries_kind;
alter table public.faq_entries
  add constraint faq_entries_kind check (kind in ('question', 'setup'));

comment on column public.faq_entries.kind is
  'question: a rule question; setup: a setup step, read before the first turn.';

-- Down:
--   alter table public.faq_entries drop column kind;
