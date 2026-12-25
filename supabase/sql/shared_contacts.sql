-- „Bendri kontaktai“: bendri komandos kontaktai (pavadinimas, kategorija, vardas pavardė, telefonas, el. paštas,
-- adresas, svetainė, komentaras). Mato ir pildo Tech, PM, Office ir Admin (aukščiau Freelance);
-- ištrinti gali tas, kas įrašė, arba Admin / PM / Office. Saugu paleisti pakartotinai.
create table if not exists public.shared_contacts (
  id           uuid primary key default gen_random_uuid(),
  title        text not null default '',
  category     text not null default '',
  person       text not null default '',
  phone        text not null default '',
  email        text not null default '',
  address      text not null default '',
  url          text not null default '',
  note         text not null default '',
  created_by   uuid default auth.uid(),
  created_name text,
  updated_by   uuid,
  updated_name text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists shared_contacts_title on public.shared_contacts (lower(title));

create or replace function public.contacts_viewer() returns boolean
  language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() in ('admin','pm','office','tech'), false)
$$;
grant execute on function public.contacts_viewer() to authenticated;

alter table public.shared_contacts enable row level security;
drop policy if exists "shared contacts view" on public.shared_contacts;
create policy "shared contacts view" on public.shared_contacts for select to authenticated using (public.contacts_viewer());
drop policy if exists "shared contacts add" on public.shared_contacts;
create policy "shared contacts add" on public.shared_contacts for insert to authenticated with check (public.contacts_viewer());
drop policy if exists "shared contacts edit" on public.shared_contacts;
create policy "shared contacts edit" on public.shared_contacts for update to authenticated using (public.contacts_viewer()) with check (public.contacts_viewer());
drop policy if exists "shared contacts remove" on public.shared_contacts;
create policy "shared contacts remove" on public.shared_contacts for delete to authenticated
  using (public.contacts_viewer() and (created_by = auth.uid() or public.my_role() in ('admin','pm','office')));
revoke all on public.shared_contacts from anon;
grant select, insert, update, delete on public.shared_contacts to authenticated;
grant select, insert, update, delete on public.shared_contacts to service_role;

notify pgrst, 'reload schema';
select 'shared_contacts' as k, count(*)::text as v from information_schema.tables where table_schema = 'public' and table_name = 'shared_contacts';
