-- ============================================================
-- „Dingę daiktai“ (Sandėlis → Dingę daiktai, tab lost): dingusių daiktų registras.
--  * lost_items — po vieną eilutę kiekvienam dingusiam daiktui (data jsonb: name, qty, status, where, at, eventId, src, resp, note, hist)
--  * mato tie, kas mato Išdavimus arba Paėmimus; keičia – kas gali keisti Išdavimus arba Paėmimus
-- Saugu paleisti pakartotinai.
-- ============================================================
create table if not exists public.lost_items (
  id         text primary key,
  data       jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by text
);
alter table public.lost_items enable row level security;
drop policy if exists "view lost items" on public.lost_items;
create policy "view lost items" on public.lost_items
  for select to authenticated using (public.can_view('handovers') or public.can_view('rentals'));
drop policy if exists "edit lost items" on public.lost_items;
create policy "edit lost items" on public.lost_items
  for all to authenticated using (public.can_edit('handovers') or public.can_edit('rentals'))
  with check (public.can_edit('handovers') or public.can_edit('rentals'));
grant select, insert, update, delete on public.lost_items to authenticated;
grant all on public.lost_items to service_role;
select 'lost_items ok' as result, count(*) as rows from public.lost_items;
