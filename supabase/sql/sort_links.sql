-- Rūšiavimas ne nariams: kiekvienas projektas turi savo nuorodą (app.eventsolutions.lt/rusiavimas.html#…) technikui be paskyros.
-- Su ja galima tik atrūšiuoti projekto įrangą; galioja iki projekto pabaigos (rp_projects.date_to). Nuoroda tikrinama pagal
-- santrauką (sha256); pati nuoroda saugoma, kad ją būtų galima nukopijuoti dar kartą. Lentelę skaito ir rašo tik serverio
-- funkcija sort-guest. Saugu paleisti pakartotinai.
create table if not exists public.sort_links (
  id              uuid primary key default gen_random_uuid(),
  project_id      text not null unique,          -- rp_projects.id
  token_hash      text not null unique,
  token           text,
  created_by      uuid,
  created_by_name text not null default '',
  created_at      timestamptz not null default now(),
  opened          jsonb not null default '[]'::jsonb  -- [{name, at}] kas atidarė
);
alter table public.sort_links enable row level security;
revoke all on public.sort_links from anon, authenticated;
grant all on public.sort_links to service_role;

-- Rūšiavimo žymės: kelios naršyklės / telefonai / nuoroda rašo tą patį load_state – kiekvieno daikto žymė imama vėlesnė
-- (sortedTs), kad vienas įrašas neištrintų kito ką tik padarytos žymės.
create or replace function public.rp_load_state_merge(cur jsonb, st jsonb) returns jsonb
  language plpgsql immutable as $$
declare s jsonb; ts jsonb; cts jsonb; k text;
begin
  st := coalesce(st, '{}'::jsonb);
  if cur is null or st->'sortedTs' is null then return st; end if;
  s := coalesce(st->'sorted', '{}'::jsonb); ts := coalesce(st->'sortedTs', '{}'::jsonb); cts := coalesce(cur->'sortedTs', '{}'::jsonb);
  for k in select jsonb_object_keys(cts) loop
    if (ts->>k) is null or (cts->>k) > (ts->>k) then
      ts := ts || jsonb_build_object(k, cts->k);
      if coalesce(cur->'sorted', '{}'::jsonb) ? k then s := s || jsonb_build_object(k, cur->'sorted'->k); else s := s - k; end if;
    end if;
  end loop;
  return st || jsonb_build_object('sorted', s, 'sortedTs', ts);
end $$;

create or replace function public.rp_set_load_state(pid text, st jsonb) returns void
  language plpgsql security definer set search_path = public as $$
begin
  if not (public.can_edit('load') or public.can_edit('newproj') or public.can_edit('projects')) then
    raise exception 'Nėra teisės';
  end if;
  update public.rp_projects set load_state = public.rp_load_state_merge(load_state, st) where id = pid;
end $$;
revoke all on function public.rp_set_load_state(text, jsonb) from public;
grant execute on function public.rp_set_load_state(text, jsonb) to authenticated;

-- nuorodos žymė (tik serverio funkcija): vienas daiktas, kiek atrūšiuota (0 – nuimti)
create or replace function public.rp_sort_guest_set(pid text, k text, n integer, who text) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare cur jsonb; now_s text := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
  select coalesce(load_state, '{}'::jsonb) into cur from public.rp_projects where id = pid for update;
  if not found then raise exception 'Projektas nerastas'; end if;
  cur := cur || jsonb_build_object(
    'sorted', case when coalesce(n, 0) > 0 then coalesce(cur->'sorted', '{}'::jsonb) || jsonb_build_object(k, n) else coalesce(cur->'sorted', '{}'::jsonb) - k end,
    'sortedTs', coalesce(cur->'sortedTs', '{}'::jsonb) || jsonb_build_object(k, now_s),
    'at', now_s, 'by', who, 'dev', 'guest');
  update public.rp_projects set load_state = cur where id = pid;
  return cur;
end $$;
revoke all on function public.rp_sort_guest_set(text, text, integer, text) from public, anon, authenticated;
grant execute on function public.rp_sort_guest_set(text, text, integer, text) to service_role;

notify pgrst, 'reload schema';
select 'sort_links' as k, count(*)::text as v from public.sort_links;
