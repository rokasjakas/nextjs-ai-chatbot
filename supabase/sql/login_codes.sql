-- ============================================================
-- ES Chatas: prisijungimas kodu (be slaptažodžio)
--  * ES Chatas programoje įvedamas el. paštas → funkcija app-login sukuria
--    vienkartinį kodą (Supabase OTP) ir įrašo jį čia
--  * to nario atidaryta EventSolutions App (Realtime) parodo kodą lange
--    „Kopijuoti“; kodas įvedamas ES Chatas programoje
--  * kodas galioja 10 min; senesni nei 1 d. įrašai ištrinami
-- Saugu paleisti pakartotinai.
-- ============================================================
create table if not exists public.login_codes (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  code        text not null,
  device      text not null default '',
  seen        boolean not null default false,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '10 minutes'
);
create index if not exists login_codes_user on public.login_codes (user_id, created_at desc);
alter table public.login_codes enable row level security;
drop policy if exists "login codes own read" on public.login_codes;
create policy "login codes own read" on public.login_codes for select to authenticated using (user_id = auth.uid());
drop policy if exists "login codes own seen" on public.login_codes;
create policy "login codes own seen" on public.login_codes for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on public.login_codes from anon, authenticated;
grant select on public.login_codes to authenticated;
grant update (seen) on public.login_codes to authenticated;
grant select, insert, update, delete on public.login_codes to service_role;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'login_codes') then
    execute 'alter publication supabase_realtime add table public.login_codes';
  end if;
end $$;

select 'login_codes' as t, count(*) from public.login_codes;
