-- ============================================================
-- Team Tracker: praleistos dienos pamaina (kalendorius) ir pakeitimų istorija
--  * tt_add_shift(...) – narys (savo paskyra) prideda baigtą pamainą už praėjusią dieną, kurią pamiršo pažymėti:
--    pradžia, pabaiga, veikla; komentaras būtinas, užfiksuojama vieta; ne senesnė nei 62 d., ne ilgesnė nei 24 val.,
--    ne ateityje ir neuždengia kitos savo pamainos
--  * pridėjimas įrašomas į time_shifts.start_edits: {added, add_start, add_end, kind, note, loc, at, by} – kaip ir kiti
--    pakeitimai (pradžia / pabaiga) ir ištrynimai (time_shift_deletions), jis lieka matomas vadovams
--  * tt_report grąžina ir ištrynusio žmogaus id (by) bei vardus visų, kurie keitė (names) – pakeitimų istorijai
-- Reikia: tracker.sql, tracker_edit*.sql, tracker_delete_shift.sql. Saugu paleisti pakartotinai.
-- ============================================================
create or replace function public.tt_add_shift(m uuid, p_token text, p_start timestamptz, p_end timestamptz, p_kind text, p_note text, p_loc jsonb) returns jsonb
  language plpgsql security definer set search_path = public, extensions as $$
declare err text; vs text; sid uuid; nt text := left(btrim(coalesce(p_note, '')), 500); k text := coalesce(nullif(btrim(coalesce(p_kind, '')), ''), 'warehouse');
begin
  err := public.tt_auth(m, null, p_token, false);
  if err is not null then return jsonb_build_object('error', err, 'auth', true); end if;
  if p_start is null or p_end is null then return jsonb_build_object('error', 'Nurodyk pradžios ir pabaigos laiką.'); end if;
  if char_length(nt) < 3 then return jsonb_build_object('error', 'Parašyk komentarą – kodėl pamainą pridedi vėliau.'); end if;
  if k not in ('warehouse','driving','standby','setup','teardown','operator') then return jsonb_build_object('error', 'Neteisinga veikla.'); end if;
  p_start := date_trunc('minute', p_start); p_end := date_trunc('minute', p_end);
  if p_end <= p_start then return jsonb_build_object('error', 'Pabaiga turi būti vėlesnė nei pradžia.'); end if;
  if p_end > now() then return jsonb_build_object('error', 'Pabaiga negali būti vėlesnė nei dabar.'); end if;
  if p_start < now() - interval '62 days' then return jsonb_build_object('error', 'Pridėti galima ne senesnę nei 2 mėnesių pamainą.'); end if;
  if p_end - p_start > interval '24 hours' then return jsonb_build_object('error', 'Pamaina ilgesnė nei 24 val. – patikrink laiką.'); end if;
  vs := public.tt_overlaps(m, '00000000-0000-0000-0000-000000000000'::uuid, p_start, p_end);
  if vs is not null then return jsonb_build_object('error', 'Šis laikas persidengia su kita tavo pamaina: '||vs||'. Pataisyk tą pamainą arba rinkis kitą laiką.'); end if;
  insert into public.time_shifts(member_id, started_by, started_at, ended_at, start_edits)
    values (m, auth.uid(), p_start, p_end, jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'added', true, 'add_start', p_start, 'add_end', p_end, 'kind', k, 'note', nt, 'loc', public.tt_loc_clean(p_loc), 'at', now(), 'by', auth.uid()))))
    returning id into sid;
  insert into public.time_entries(shift_id, kind, started_at, ended_at) values (sid, k, p_start, p_end);
  return public.tt_state_of(m);
end $$;
revoke all on function public.tt_add_shift(uuid, text, timestamptz, timestamptz, text, text, jsonb) from public, anon;
grant execute on function public.tt_add_shift(uuid, text, timestamptz, timestamptz, text, text, jsonb) to authenticated;

-- the report: also who deleted, and the names of everyone who changed something (for the history)
create or replace function public.tt_report(m uuid, p_token text, p_from timestamptz, p_to timestamptz) returns jsonb
  language plpgsql security definer set search_path = public, extensions as $$
declare err text;
begin
  err := public.tt_auth(m, null, p_token, true);
  if err is not null then return jsonb_build_object('error', err, 'auth', true); end if;
  return jsonb_build_object('member', (select jsonb_build_object('id', id, 'name', name, 'demo', demo) from public.tracker_members where id = m),
    'shifts', coalesce((select jsonb_agg(public.tt_shift_json(s.id) order by s.started_at desc) from public.time_shifts s
       where s.member_id = m and s.started_at < p_to and coalesce(s.ended_at, now()) > p_from), '[]'::jsonb),
    'deleted', coalesce((select jsonb_agg(jsonb_build_object('shift', d.shift, 'note', d.note, 'loc', d.loc, 'at', d.at, 'by', d.by) order by d.at desc)
       from public.time_shift_deletions d
       where d.member_id = m and (d.shift->>'started_at')::timestamptz < p_to and coalesce((d.shift->>'ended_at')::timestamptz, d.at) > p_from), '[]'::jsonb),
    'names', coalesce((select jsonb_object_agg(p.id, coalesce(nullif(btrim(coalesce(to_jsonb(p)->>'first_name', '')||' '||coalesce(to_jsonb(p)->>'last_name', '')), ''), to_jsonb(p)->>'full_name', ''))
       from public.profiles p where p.id in (
         select (e->>'by')::uuid from public.time_shifts s, jsonb_array_elements(coalesce(s.start_edits, '[]'::jsonb)) e
           where s.member_id = m and e ? 'by' and (e->>'by') ~ '^[0-9a-f-]{36}$'
         union select d.by from public.time_shift_deletions d where d.member_id = m and d.by is not null)), '{}'::jsonb));
end $$;

notify pgrst, 'reload schema';
