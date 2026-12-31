-- ============================================================
-- led_projects.sql — LED planuotojo projektai debesyje (Įrankiai → LED skaičiuoklė → PDF ir dalijimasis)
--  * vienas įrašas = visas projektas (visi ekranai) JSON pavidalu
--  * mato ir atidaro visa komanda (prisijungę); keisti / trinti – kas sukūrė arba administratorius
--  * peržiūros nuoroda ?ledp=<raktas> – be prisijungimo, tik skaityti (led_shared)
-- Saugu paleisti pakartotinai.
-- ============================================================
create table if not exists public.led_projects (
  id           uuid primary key default gen_random_uuid(),
  name         text not null default 'Projektas',
  data         jsonb not null default '{}'::jsonb,
  screens      int not null default 1,
  cabs         int not null default 0,
  owner        uuid default auth.uid(),
  owner_name   text,
  share_token  text not null unique default replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
alter table public.led_projects enable row level security;
drop policy if exists "led projects read" on public.led_projects;
create policy "led projects read" on public.led_projects for select to authenticated using (true);
drop policy if exists "led projects add" on public.led_projects;
create policy "led projects add" on public.led_projects for insert to authenticated with check (owner = auth.uid());
drop policy if exists "led projects change" on public.led_projects;
create policy "led projects change" on public.led_projects for update to authenticated using (owner = auth.uid() or public.is_admin()) with check (true);
drop policy if exists "led projects remove" on public.led_projects;
create policy "led projects remove" on public.led_projects for delete to authenticated using (owner = auth.uid() or public.is_admin());
revoke all on public.led_projects from anon;
grant select, insert, update, delete on public.led_projects to authenticated;
grant all on public.led_projects to service_role;

-- the read-only link: the project by its share key (no sign-in needed)
create or replace function public.led_shared(p_token text) returns jsonb
  language sql stable security definer set search_path = public as $$
  select jsonb_build_object('name', name, 'data', data, 'updated_at', updated_at)
  from public.led_projects where share_token = p_token and length(coalesce(p_token, '')) >= 32;
$$;
revoke all on function public.led_shared(text) from public;
grant execute on function public.led_shared(text) to anon, authenticated;
notify pgrst, 'reload schema';
