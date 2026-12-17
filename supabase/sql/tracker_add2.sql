-- ============================================================
-- Team Tracker: praleista diena – renginys ir kelios veiklos
--  * time_shifts.event_name / event_id – kokiame renginyje dirbta (pasirinkta iš kalendoriaus arba įrašyta)
--  * tt_add_day(...) – narys (savo paskyra) prideda pamirštos dienos pamainą iš kelių veiklų
--    [{kind, start, end}] (sandėlis, vairavimas, montažas, operatorius, … , pertrauka); pamaina – nuo pirmos veiklos
--    pradžios iki paskutinės pabaigos; veiklos negali persidengti; komentaras būtinas, vieta užfiksuojama;
--    pridėjimas su visomis veiklomis ir renginiu įrašomas į pamainos žurnalą (start_edits) – kas, kada, iš kur
--  * tt_shift_json grąžina ir renginį
-- Reikia: tracker_add.sql. Saugu paleisti pakartotinai.
-- ============================================================
alter table public.time_shifts add column if not exists event_name text not null default '';
alter table public.time_shifts add column if not exists event_id text;

create or replace function public.tt_shift_json(sid uuid) returns jsonb
  language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', s.id, 'started_at', s.started_at, 'ended_at', s.ended_at,
    'start_loc', s.start_loc, 'end_loc', s.end_loc, 'start_edits', s.start_edits, 'note', s.note,
    'event_name', s.event_name, 'event_id', s.event_id,
    'entries', coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'started_at', e.started_at, 'ended_at', e.ended_at) order by e.started_at)
                         from public.time_entries e where e.shift_id = s.id), '[]'::jsonb))
  from public.time_shifts s where s.id = sid
$$;

create or replace function public.tt_add_day(m uuid, p_token text, p_event text, p_event_id text, p_parts jsonb, p_note text, p_loc jsonb) returns jsonb
  language plpgsql security definer set search_path = public, extensions as $$
declare err text; vs text; sid uuid; nt text := left(btrim(coalesce(p_note, '')), 500); ev text := left(btrim(coalesce(p_event, '')), 200);
  a timestamptz; z timestamptz; r record; prev timestamptz; n int := 0; parts jsonb := '[]'::jsonb;
begin
  err := public.tt_auth(m, null, p_token, false);
  if err is not null then return jsonb_build_object('error', err, 'auth', true); end if;
  if char_length(nt) < 3 then return jsonb_build_object('error', 'Parašyk komentarą – kodėl dieną pridedi vėliau.'); end if;
  if jsonb_typeof(p_parts) <> 'array' or jsonb_array_length(p_parts) = 0 then return jsonb_build_object('error', 'Pridėk bent vieną veiklą su laiku.'); end if;
  if jsonb_array_length(p_parts) > 20 then return jsonb_build_object('error', 'Per daug veiklų (daugiausia 20).'); end if;
  for r in select date_trunc('minute', (x->>'start')::timestamptz) s0, date_trunc('minute', (x->>'end')::timestamptz) s1, coalesce(x->>'kind', '') k
           from jsonb_array_elements(p_parts) x order by (x->>'start')::timestamptz loop
    n := n + 1;
    if r.k not in ('warehouse','driving','standby','setup','teardown','operator','break') then return jsonb_build_object('error', 'Neteisinga veikla.'); end if;
    if r.s0 is null or r.s1 is null or r.s1 <= r.s0 then return jsonb_build_object('error', 'Kiekvienos veiklos pabaiga turi būti vėlesnė nei pradžia.'); end if;
    if prev is not null and r.s0 < prev then return jsonb_build_object('error', 'Veiklos persidengia – pataisyk laikus.'); end if;
    prev := r.s1; a := least(coalesce(a, r.s0), r.s0); z := greatest(coalesce(z, r.s1), r.s1);
    parts := parts || jsonb_build_array(jsonb_build_object('kind', r.k, 'start', r.s0, 'end', r.s1));
  end loop;
  if z > now() then return jsonb_build_object('error', 'Pabaiga negali būti vėlesnė nei dabar.'); end if;
  if a < now() - interval '62 days' then return jsonb_build_object('error', 'Pridėti galima ne senesnę nei 2 mėnesių dieną.'); end if;
  if z - a > interval '24 hours' then return jsonb_build_object('error', 'Diena ilgesnė nei 24 val. – patikrink laikus.'); end if;
  vs := public.tt_overlaps(m, '00000000-0000-0000-0000-000000000000'::uuid, a, z);
  if vs is not null then return jsonb_build_object('error', 'Šis laikas persidengia su kita tavo pamaina: '||vs||'. Pataisyk tą pamainą arba rinkis kitą laiką.'); end if;
  insert into public.time_shifts(member_id, started_by, started_at, ended_at, event_name, event_id, start_edits)
    values (m, auth.uid(), a, z, ev, nullif(left(btrim(coalesce(p_event_id, '')), 80), ''), jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'added', true, 'add_start', a, 'add_end', z, 'parts', parts, 'event', nullif(ev, ''), 'note', nt, 'loc', public.tt_loc_clean(p_loc), 'at', now(), 'by', auth.uid()))))
    returning id into sid;
  insert into public.time_entries(shift_id, kind, started_at, ended_at)
    select sid, x->>'kind', (x->>'start')::timestamptz, (x->>'end')::timestamptz from jsonb_array_elements(parts) x;
  return public.tt_state_of(m);
end $$;
revoke all on function public.tt_add_day(uuid, text, text, text, jsonb, text, jsonb) from public, anon;
grant execute on function public.tt_add_day(uuid, text, text, text, jsonb, text, jsonb) to authenticated;
notify pgrst, 'reload schema';
