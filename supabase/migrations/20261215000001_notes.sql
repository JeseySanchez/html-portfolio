-- Phase 2 / F13: notes and bookmarks in lessons.
-- See docs/DATABASE_SCHEMA.md §2 and docs/DECISIONS.md D-028.
--
-- Unlike tutor messages and assessment responses, notes and bookmarks are the learner's own words,
-- so learners may write them directly (RLS: own rows, on lessons they can read). A per-user cap
-- protects the table from a script writing without end through the public REST API.

create table public.notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- MVP: every note belongs to a lesson. Free notes and notebook notes arrive with the Research Lab.
  lesson_id uuid not null,
  path_id uuid not null,
  body text not null check (char_length(btrim(body)) between 1 and 20000),
  -- The lesson passage the note is about, if the learner selected one.
  quote text check (quote is null or char_length(quote) between 1 and 1000),
  -- The lesson heading the note was written under (for display and jumping back).
  section_id text check (section_id is null or section_id ~ '^[a-z0-9-]{1,120}$'),
  section_title text check (section_title is null or char_length(section_title) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint notes_lesson_fk foreign key (lesson_id, path_id) references public.lessons (id, path_id) on delete cascade
);
create index notes_user_idx on public.notes (user_id, updated_at desc);
create index notes_lesson_idx on public.notes (user_id, lesson_id, created_at);
create trigger notes_updated_at before update on public.notes
  for each row execute function public.set_updated_at();

-- One bookmark per lesson; it remembers the section the learner was reading.
create table public.bookmarks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  lesson_id uuid not null,
  path_id uuid not null,
  section_id text check (section_id is null or section_id ~ '^[a-z0-9-]{1,120}$'),
  section_title text check (section_title is null or char_length(section_title) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint bookmarks_user_lesson_key unique (user_id, lesson_id),
  constraint bookmarks_lesson_fk foreign key (lesson_id, path_id) references public.lessons (id, path_id) on delete cascade
);
create index bookmarks_user_idx on public.bookmarks (user_id, updated_at desc);
create trigger bookmarks_updated_at before update on public.bookmarks
  for each row execute function public.set_updated_at();

-- Caps per learner (generous; the app never gets near them in normal use).
create function public.enforce_note_caps() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  cap integer := case tg_table_name when 'notes' then 5000 else 2000 end;
  n integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(tg_table_name || ':' || new.user_id::text, 0));
  if tg_table_name = 'notes' then
    select count(*) into n from public.notes where user_id = new.user_id;
  else
    select count(*) into n from public.bookmarks where user_id = new.user_id;
  end if;
  if n >= cap then
    raise exception 'limit reached: % per learner', cap using errcode = 'P0001', hint = 'note_cap';
  end if;
  return new;
end;
$$;
revoke execute on function public.enforce_note_caps() from public;
create trigger notes_cap before insert on public.notes for each row execute function public.enforce_note_caps();
create trigger bookmarks_cap before insert on public.bookmarks for each row execute function public.enforce_note_caps();

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
alter table public.notes enable row level security;
alter table public.bookmarks enable row level security;

-- A learner can annotate only lessons they can read (lessons RLS applies inside the subquery).
create policy notes_select_own on public.notes for select to authenticated
  using (user_id = (select auth.uid()));
create policy notes_insert_own on public.notes for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.lessons l where l.id = lesson_id));
create policy notes_update_own on public.notes for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy notes_delete_own on public.notes for delete to authenticated
  using (user_id = (select auth.uid()));
grant select, delete on public.notes to authenticated;
grant insert (user_id, lesson_id, path_id, body, quote, section_id, section_title) on public.notes to authenticated;
grant update (body) on public.notes to authenticated;

create policy bookmarks_select_own on public.bookmarks for select to authenticated
  using (user_id = (select auth.uid()));
create policy bookmarks_insert_own on public.bookmarks for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.lessons l where l.id = lesson_id));
create policy bookmarks_update_own on public.bookmarks for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy bookmarks_delete_own on public.bookmarks for delete to authenticated
  using (user_id = (select auth.uid()));
grant select, delete on public.bookmarks to authenticated;
grant insert (user_id, lesson_id, path_id, section_id, section_title) on public.bookmarks to authenticated;
grant update (section_id, section_title) on public.bookmarks to authenticated;
