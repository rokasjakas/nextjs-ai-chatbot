-- ============================================================
-- people7.sql — Bookingas: sutartas darbo laikas ir komentaras į laišką
--  * contact_calls.work_time — dienos darbų pradžia (HH:MM), rodoma laiške
--  * contact_calls.mail_note — komentaro tekstas, kurį gavėjas mato laiške („į laišką“)
-- Saugu paleisti pakartotinai. Lentelės teisės (grant) nesikeičia.
-- ============================================================
alter table public.contact_calls add column if not exists work_time text;
alter table public.contact_calls add column if not exists mail_note text;
notify pgrst, 'reload schema';
select 'contact_calls' t, count(*) filter (where work_time is not null) with_time, count(*) filter (where mail_note is not null) with_note from public.contact_calls;
-- the members update them too (people8.sql – this was missing at first)
grant update (work_time, mail_note) on public.contact_calls to authenticated;
