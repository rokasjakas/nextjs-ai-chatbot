-- Chat → Meetai (v951): a meeting recorded in the app – its date, name, the text written down from the
-- microphone piece by piece, and the AI summary. Every member who may use the chat sees the meetings;
-- the one who recorded it (or an administrator) changes / deletes it.
create table if not exists public.meet_notes (
  id          uuid primary key default gen_random_uuid(),
  title       text not null default '',
  meet_date   date not null default current_date,
  created_by  uuid default auth.uid() references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  started_at  timestamptz,
  ended_at    timestamptz,
  duration_s  int not null default 0,
  status      text not null default 'draft' check (status in ('draft','recording','processing','done','error')),
  transcript  text not null default '',
  summary     text not null default '',
  err         text
);
create index if not exists meet_notes_date on public.meet_notes (meet_date desc, created_at desc);
alter table public.meet_notes enable row level security;

drop policy if exists meet_notes_read on public.meet_notes;
create policy meet_notes_read on public.meet_notes for select to authenticated
  using (public.is_approved() and public.user_can_chat(auth.uid()));
drop policy if exists meet_notes_add on public.meet_notes;
create policy meet_notes_add on public.meet_notes for insert to authenticated
  with check (public.is_approved() and public.user_can_chat(auth.uid()) and created_by = auth.uid());
drop policy if exists meet_notes_edit on public.meet_notes;
create policy meet_notes_edit on public.meet_notes for update to authenticated
  using (created_by = auth.uid() or public.is_admin()) with check (created_by = auth.uid() or public.is_admin());
drop policy if exists meet_notes_del on public.meet_notes;
create policy meet_notes_del on public.meet_notes for delete to authenticated
  using (created_by = auth.uid() or public.is_admin());

grant select, insert, update, delete on public.meet_notes to authenticated;
grant all on public.meet_notes to service_role;

select 'meet_notes ok' as result, count(*) from public.meet_notes;
